"""Replay the source and check every bounded ordering with TLC."""

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


SKILL = Path(__file__).resolve().parent
JAR_SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"


def check(work):
    if os.environ.get("TLA2TOOLS"):
        jar = Path(os.environ["TLA2TOOLS"]).resolve()
    else:
        subprocess.run(["gh", "release", "download", "v1.7.4", "--repo", "tlaplus/tlaplus",
                        "--pattern", "tla2tools.jar", "--dir", str(work)], check=True)
        jar = work / "tla2tools.jar"
    if hashlib.sha256(jar.read_bytes()).hexdigest() != JAR_SHA256:
        raise SystemExit("SHA-256 mismatch for tla2tools.jar (release v1.7.4)")

    runs = json.loads(subprocess.check_output(["node", SKILL / "replay.cjs"], text=True))
    duplicate = False
    recovered = True
    for label, run in runs.items():
        statuses = run["statuses"]
        print(f"{label}: HTTP {', '.join(map(str, statuses))}", flush=True)
        duplicate |= statuses.count(200) > 1
        expected = [200] if label == "initialSuccess" else [400, 200]
        recovered &= statuses == expected
    clears = "FALSE" if runs["initialSuccess"]["retained"] else "TRUE"
    print(f"Source observation: AckClearsPayload = {clears}", flush=True)

    shutil.copyfile(SKILL / "RunEndDelivery.tla", work / "RunEndDelivery.tla")
    config = (SKILL / "RunEndDelivery.cfg").read_text()
    config, matched = re.subn(r"^CONSTANT AckClearsPayload = (TRUE|FALSE)$",
                              f"CONSTANT AckClearsPayload = {clears}", config, flags=re.M)
    if matched != 1:
        raise SystemExit("Expected one AckClearsPayload assignment in RunEndDelivery.cfg")
    (work / "RunEndDelivery.cfg").write_text(config)
    result = subprocess.run(["java", "-XX:+UseParallelGC", "-Xmx256m", "-cp", str(jar),
                             "tlc2.TLC", "-workers", "1", "-fp", "0", "RunEndDelivery"],
                            cwd=work)
    if result.returncode == 0 and duplicate:
        raise SystemExit("Model passed, but the listener replay acknowledged a duplicate")
    if result.returncode == 12 and not duplicate:
        raise SystemExit("Model found a duplicate that the listener schedules did not reproduce")
    if result.returncode == 0 and not recovered:
        raise SystemExit("Unexpected delivery sequence in listener replay")
    return result.returncode


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="t3-tots-tlc-") as directory:
        raise SystemExit(check(Path(directory)))
