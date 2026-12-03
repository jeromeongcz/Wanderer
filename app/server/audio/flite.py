"""Generate one local Flite utterance and its phoneme timings from the same synthesis."""
import ctypes as c
from ctypes.util import find_library
import json
from pathlib import Path
import sys
import wave

TEXT = sys.stdin.read(700).strip()
if not TEXT or len(TEXT) > 600:
    raise ValueError("Enter 1–600 characters")
VOICE = sys.argv[2] if len(sys.argv) > 2 else "cmu_us_slt"
if VOICE not in {"cmu_us_slt", "cmu_us_kal", "cmu_us_awb", "cmu_us_rms"}:
    raise ValueError("Unsupported local Flite voice")


def bind(lib, name, out, *args):
    method = getattr(lib, name)
    method.restype = out
    method.argtypes = args
    return method


def main(folder):
    pointer, string = c.c_void_p, c.c_char_p
    lib = c.CDLL(find_library("flite") or "libflite.so.1", mode=c.RTLD_GLOBAL)
    voice_lib = c.CDLL(find_library("flite_" + VOICE) or "libflite_" + VOICE + ".so.1")
    bind(lib, "flite_init", c.c_int)()
    voice = bind(voice_lib, "register_" + VOICE, pointer, string)(None)
    utterance = bind(lib, "flite_synth_text", pointer, string, pointer)(TEXT.encode(), voice)
    if not utterance:
        raise RuntimeError("Flite synthesis returned no audio")
    try:
        output = folder / "voice.wav"
        audio = bind(lib, "utt_wave", pointer, pointer)(utterance)
        if not audio or bind(lib, "cst_wave_save_riff", c.c_int, pointer, string)(audio, str(output).encode()) != 0:
            raise RuntimeError("Could not write Flite audio")
        relation = bind(lib, "utt_relation", pointer, pointer, string)(utterance, b"Segment")
        item = bind(lib, "relation_head", pointer, pointer)(relation) if relation else None
        step = bind(lib, "item_next", pointer, pointer)
        read_s = bind(lib, "item_feat_string", string, pointer, string)
        read_f = bind(lib, "item_feat_float", c.c_float, pointer, string)
        previous = 0.0
        phones = []
        while item:
            end = round(read_f(item, b"end"), 5)
            if end > previous:
                phones.append([previous, end, read_s(item, b"name").decode()])
                previous = end
            item = step(item)
        with wave.open(str(output), "rb") as wav:
            seconds = wav.getnframes() / wav.getframerate()
        # Some voices truncate their synthesized trailing pause. Trim silence, not
        # spoken phonemes, to match the waveform that the player actually hears.
        while phones and phones[-1][0] >= seconds and phones[-1][2] in {"pau", "sil"}:
            phones.pop()
        if phones and phones[-1][2] in {"pau", "sil"} and phones[-1][1] > seconds:
            phones[-1][1] = seconds
        if not phones or abs(phones[-1][1] - seconds) > 0.08:
            raise RuntimeError("Phone timestamps do not match the audio")
        (folder / "speech.json").write_text(json.dumps(
            {"text": TEXT, "voice": VOICE, "seconds": seconds, "phones": phones},
            indent=2) + "\n")
    finally:
        bind(lib, "delete_utterance", None, pointer)(utterance)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
