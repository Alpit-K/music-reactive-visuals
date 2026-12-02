# /// script
# requires-python = "==3.13.*"
# dependencies = ["mido==1.3.3", "python-rtmidi==1.5.8"]
# ///
"""Phase 2 first test: can another app read the FLX4's MIDI while rekordbox runs, leaving rekordbox untouched?

Listens to every MIDI input macOS offers (picking up devices that appear later), prints each message
and writes it to logs/midi-probe-<time>.jsonl. Read-only: it never opens a MIDI output, so it cannot
send anything to the controller or to rekordbox.

Usage: uv run probes/midi_probe.py   (Ctrl-C to stop)
"""
import json
import time
from datetime import datetime
from pathlib import Path

import mido

start = time.monotonic()
log_path = Path(__file__).resolve().parent.parent / "logs" / f"midi-probe-{datetime.now():%Y%m%d-%H%M%S}.jsonl"
log_path.parent.mkdir(exist_ok=True)
log = log_path.open("a", buffering=1)


def receiver(port_name):
    def on_message(msg):
        t = time.monotonic() - start
        print(f"{t:9.3f}  {port_name}  {msg}", flush=True)
        log.write(json.dumps({"t": round(t, 4), "port": port_name, **msg.dict()}) + "\n")
    return on_message


print(f"logging to {log_path}", flush=True)
if not mido.get_input_names():
    print("no MIDI inputs yet — plug in the controller", flush=True)
ports = {}
try:
    while True:
        names = set(mido.get_input_names())
        for name in names - ports.keys():
            ports[name] = mido.open_input(name, callback=receiver(name))
            print(f"listening: {name}", flush=True)
        for name in ports.keys() - names:
            ports.pop(name).close()
            print(f"gone: {name}", flush=True)
        time.sleep(2)
except KeyboardInterrupt:
    pass
finally:
    for port in ports.values():
        port.close()
    log.close()
