# /// script
# requires-python = "==3.13.*"
# dependencies = ["mido==1.3.3", "python-rtmidi==1.5.8"]
# ///
"""A fake FLX4 for headless tests: a virtual MIDI source named "DDJ-FLX4 (fake)" that plays a script, then holds.

Script lines: `<seconds from start> <status> <data1> <data2>` (decimal; `#` starts a comment), e.g. `2.0 176 19 127`
is deck 1's channel fader to the top. Messages are those of spike-findings §13.

Usage: uv run probes/fake_flx4.py [--script <file>] [--hold <seconds after the last message>]
"""
import argparse
import time

import mido

parser = argparse.ArgumentParser()
parser.add_argument("--script")
parser.add_argument("--hold", type=float, default=5.0)
args = parser.parse_args()

steps = []
if args.script:
    for line in open(args.script):
        line = line.split("#")[0].split()
        if line:
            steps.append((float(line[0]), [int(x) for x in line[1:4]]))

port = mido.open_output("DDJ-FLX4 (fake)", virtual=True)
print("fake FLX4 up", flush=True)
start = time.monotonic()
for at, data in sorted(steps, key=lambda s: s[0]):
    time.sleep(max(0.0, at - (time.monotonic() - start)))
    port.send(mido.Message.from_bytes(data))
time.sleep(args.hold)
port.close()
