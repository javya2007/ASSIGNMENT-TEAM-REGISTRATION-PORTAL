"""Isolated concurrency & load test runner for 100, 250, and 500 concurrent users.

Runs against a local Uvicorn instance backed by an isolated temporary SQLite/test
database (never touches production PostgreSQL) and measures Avg, P50, P95, P99,
throughput (RPS), and error rate across portal, login, lookup, team, and admin flows.
"""

from __future__ import annotations

import asyncio
from datetime import date
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time

import httpx
import uvicorn

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, max(0, int(round((pct / 100.0) * (len(sorted_vals) - 1)))))
    return sorted_vals[idx]


def _setup_isolated_db(db_path: Path) -> tuple[list[str], str]:
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app.database import Base, get_db
    from app.main import app
    from app.models import Student
    from app.security import create_access_token, hash_secret
    from app.seed import ensure_seed_data

    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False, "timeout": 30},
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(
        bind=engine, autocommit=False, autoflush=False, expire_on_commit=False
    )

    student_regs: list[str] = []
    dob_hash = hash_secret("15-08-2006")
    with TestSession() as db:
        ensure_seed_data(db)
        students = []
        for i in range(1, 505):
            reg = f"25091A{i:04d}"
            student_regs.append(reg)
            students.append(
                Student(
                    registration_number=reg,
                    name=f"Load Student {i}",
                    date_of_birth=date(2006, 8, 15),
                    password_hash=dob_hash,
                    gender="Male" if i % 2 == 1 else "Female",
                    section="A1" if i <= 252 else "A4",
                    group_name="A" if i <= 252 else "B",
                )
            )
        db.add_all(students)
        db.commit()

    def override_get_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    admin_token = create_access_token("admin", "admin")
    return student_regs, admin_token


async def _simulate_user(
    client: httpx.AsyncClient,
    idx: int,
    reg_no: str,
    partner_reg: str,
    admin_token: str,
    latencies: list[float],
    errors: list[str],
) -> None:
    async def timed(method: str, url: str, **kwargs):
        t0 = time.perf_counter()
        try:
            resp = await client.request(method, url, **kwargs)
            ms = (time.perf_counter() - t0) * 1000.0
            latencies.append(ms)
            if resp.status_code >= 500:
                errors.append(f"{method} {url} -> {resp.status_code}")
            return resp
        except Exception as exc:
            ms = (time.perf_counter() - t0) * 1000.0
            latencies.append(ms)
            errors.append(f"{method} {url} -> {type(exc).__name__}")
            return None

    # 1. Portal status
    await timed("GET", "/api/portal/status")
    # 2. Student login
    login_res = await timed(
        "POST",
        "/api/auth/student/login",
        json={"registration_number": reg_no, "password": "15/08/2006"},
    )
    if login_res is None or login_res.status_code != 200:
        if login_res is not None:
            errors.append(f"login {reg_no} -> {login_res.status_code}")
        return
    token = login_res.json()["access_token"]
    hdrs = {"Authorization": f"Bearer {token}"}

    # 3. Profile + Member lookup
    await timed("GET", "/api/student/me", headers=hdrs)
    await timed(
        "POST",
        "/api/teams/verify-member",
        headers=hdrs,
        json={"registration_number": partner_reg},
    )

    # 4. Every 10th odd user submits a 2-member team with the adjacent even student
    if idx % 20 == 1:
        await timed(
            "POST",
            "/api/teams/submit",
            headers=hdrs,
            json={
                "team_size": 2,
                "terms_accepted": True,
                "members": [
                    {
                        "registration_number": reg_no,
                        "mobile_number": f"98{idx:08d}",
                        "email": f"load{idx}@example.com",
                        "github_url": f"https://github.com/loaduser{idx}",
                        "linkedin_url": f"https://www.linkedin.com/in/load-user-{idx}/",
                    },
                    {
                        "registration_number": partner_reg,
                        "mobile_number": f"97{idx:08d}",
                        "email": f"loadp{idx}@example.com",
                        "github_url": f"https://github.com/loadpartner{idx}",
                        "linkedin_url": f"https://www.linkedin.com/in/load-partner-{idx}/",
                    },
                ],
            },
        )
        await timed("GET", "/api/teams/my-team", headers=hdrs)

    # 5. Periodic admin stats check
    if idx % 25 == 0:
        await timed(
            "GET",
            "/api/admin/stats",
            headers={"Authorization": f"Bearer {admin_token}"},
        )


async def _run_tier(base_url: str, concurrency: int, student_regs: list[str], admin_token: str) -> dict:
    latencies: list[float] = []
    errors: list[str] = []
    limits = httpx.Limits(max_connections=concurrency + 50, max_keepalive_connections=concurrency)
    async with httpx.AsyncClient(base_url=base_url, timeout=30.0, limits=limits) as client:
        t_start = time.perf_counter()
        tasks = [
            _simulate_user(
                client,
                i + 1,
                student_regs[i],
                student_regs[i + 1] if (i + 1) < len(student_regs) else student_regs[0],
                admin_token,
                latencies,
                errors,
            )
            for i in range(concurrency)
        ]
        await asyncio.gather(*tasks)
        elapsed = time.perf_counter() - t_start

    latencies.sort()
    total_reqs = len(latencies)
    return {
        "users": concurrency,
        "requests": total_reqs,
        "elapsed_s": round(elapsed, 2),
        "rps": round(total_reqs / elapsed, 1) if elapsed > 0 else 0.0,
        "avg_ms": round(statistics.mean(latencies), 1) if latencies else 0.0,
        "p50_ms": round(_percentile(latencies, 50), 1),
        "p95_ms": round(_percentile(latencies, 95), 1),
        "p99_ms": round(_percentile(latencies, 99), 1),
        "errors": len(errors),
        "error_pct": round((len(errors) / total_reqs) * 100.0, 2) if total_reqs else 0.0,
        "sample_errors": errors[:5],
    }


def main() -> int:
    os.environ["ENVIRONMENT"] = "development"
    os.environ["AUTO_SEED_ON_STARTUP"] = "false"
    os.environ["RATE_LIMIT_ENABLED"] = "false"

    tmp_dir = Path(tempfile.mkdtemp(prefix="portal_loadtest_"))
    db_path = tmp_dir / "loadtest.db"
    student_regs, admin_token = _setup_isolated_db(db_path)

    from app.main import app

    port = 8199
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    server = uvicorn.Server(config)

    import threading

    t = threading.Thread(target=server.run, daemon=True)
    t.start()
    while not server.started:
        time.sleep(0.05)

    try:
        base_url = f"http://127.0.0.1:{port}"
        for users in (100, 250, 500):
            res = asyncio.run(_run_tier(base_url, users, student_regs, admin_token))
            print(
                f"LOAD_TIER={res['users']} reqs={res['requests']} time={res['elapsed_s']}s "
                f"rps={res['rps']} avg={res['avg_ms']}ms p50={res['p50_ms']}ms "
                f"p95={res['p95_ms']}ms p99={res['p99_ms']}ms err={res['errors']} ({res['error_pct']}%)"
            )
            if res["sample_errors"]:
                print("  SAMPLE_ERRORS:", res["sample_errors"])
    finally:
        server.should_exit = True
        t.join(timeout=5)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
