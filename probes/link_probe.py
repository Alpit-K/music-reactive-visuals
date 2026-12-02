# /// script
# requires-python = ">=3.12"
# dependencies = ["aalink==0.2.3"]
# ///
"""Ableton Link checks before V3 (design §11): does a listening peer ever move rekordbox's tempo, and does
Link's bar line fall on the track's downbeat?

Joins the Link session, prints every beat with bar 1 marked, and logs it to logs/link-probe-<time>.jsonl.
It never sets the tempo once running; --tempo is only the tempo it would start a session with if it is
the first peer — which is the safety check.

Usage: uv run probes/link_probe.py [--tempo 100]   (Ctrl-C to stop)
"""
import argparse
import asyncio
import json
import math
import time
from datetime import datetime
from pathlib import Path

from aalink import Link


async def main(tempo):
    log_path = Path(__file__).resolve().parent.parent / "logs" / f"link-probe-{datetime.now():%Y%m%d-%H%M%S}.jsonl"
    log_path.parent.mkdir(exist_ok=True)
    print(f"logging to {log_path}", flush=True)
    link = Link(tempo)
    link.quantum = 4
    link.enabled = True
    start = time.monotonic()
    last = None
    with log_path.open("a", buffering=1) as log:
        while True:
            beat = math.floor(link.beat)
            if last is not None and beat != last:
                pos = int(link.phase) + 1
                mark = "==== BAR 1 ====" if pos == 1 else f"            {pos}"
                print(f"{mark}   tempo={link.tempo:.2f} peers={link.num_peers}", flush=True)
                log.write(json.dumps({"t": round(time.monotonic() - start, 4), "beat": round(link.beat, 3),
                                      "pos": pos, "tempo": round(link.tempo, 3), "peers": link.num_peers}) + "\n")
            last = beat
            await asyncio.sleep(0.002)


parser = argparse.ArgumentParser()
parser.add_argument("--tempo", type=float, default=120.0)
try:
    asyncio.run(main(parser.parse_args().tempo))
except KeyboardInterrupt:
    pass
