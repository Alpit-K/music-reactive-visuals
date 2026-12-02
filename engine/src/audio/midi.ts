/** One MIDI message from the FLX4, stamped with session time (design §5 *Hands*). */
export type MidiMessage = { t: number; data: [number, number, number] };

/**
 * Listens to every MIDI input whose name contains `device` — read-only: no output is ever opened, and no sysex.
 * Inputs that appear later (the FLX4 plugged in mid-set) are picked up; `onConnected(false)` fires when the last one
 * goes. Resolves false when Web MIDI is missing or refused — Chrome keeps its grant under `midi_sysex` even for plain
 * MIDI (2026-11-19, headless test), which the launcher writes into the profile.
 */
export async function openMidi(device: string, now: () => number, onMessage: (m: MidiMessage) => void, onConnected: (on: boolean) => void): Promise<boolean> {
  if (!navigator.requestMIDIAccess) return false;
  let access: MIDIAccess;
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
  } catch {
    return false;
  }
  const attached = new Set<string>();
  let on = false;
  const attach = () => {
    const live = [...access.inputs.values()].filter((i) => i.name?.includes(device) && i.state === 'connected');
    for (const input of live) {
      if (attached.has(input.id)) continue;
      attached.add(input.id);
      input.onmidimessage = (e) => {
        const d = e.data;
        // Channel messages only (note, CC, pitch bend): no clock, no sysex.
        if (d && d.length === 3 && d[0] >= 0x80 && d[0] <= 0xef) onMessage({ t: now(), data: [d[0], d[1], d[2]] });
      };
    }
    for (const id of [...attached]) if (!live.some((i) => i.id === id)) attached.delete(id);
    if (on !== attached.size > 0) {
      on = attached.size > 0;
      onConnected(on);
    }
  };
  access.onstatechange = attach;
  attach();
  return true;
}
