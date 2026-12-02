"""Generate one local Flite utterance and its phoneme timings from the same synthesis."""
import ctypes as c
from ctypes.util import find_library
import json
from pathlib import Path
import sys
import wave

VOICES = {"slt": "cmu_us_slt", "rms": "cmu_us_rms"}


def open_library(key, mode=c.DEFAULT_MODE):
    files = [find_library(key), "lib" + key + ".so.1"]
    if sys.platform == "darwin":
        # Ctypes may not search Apple Silicon's Homebrew prefix.
        names = ("lib" + key + ".dylib", "lib" + key + ".1.dylib")
        files += [str(Path(prefix) / name) for prefix in ("/opt/homebrew/lib", "/usr/local/lib") for name in names]
    for path in files:
        if path:
            try:
                return c.CDLL(path, mode=mode)
            except OSError:
                continue
    raise OSError("Local Flite library is unavailable: " + key)


def load_engine():
    return open_library("flite", c.RTLD_GLOBAL)


def load_voice(name):
    code = VOICES[name]
    return bind(open_library("flite_" + code), "register_" + code, c.c_void_p, c.c_char_p)


def installed():
    try:
        load_engine()
    except OSError:
        return []
    result = []
    for name in VOICES:
        try:
            load_voice(name)
            result.append(name)
        except (OSError, AttributeError):
            continue
    return result


def bind(lib, name, out, *args):
    method = getattr(lib, name)
    method.restype = out
    method.argtypes = args
    return method


def main(folder, name):
    text = sys.stdin.read(700).strip()
    if not text or len(text) > 600:
        raise ValueError("Enter 1–600 characters")
    pointer, string = c.c_void_p, c.c_char_p
    lib = load_engine()
    bind(lib, "flite_init", c.c_int)()
    voice = load_voice(name)(None)
    if not voice:
        raise RuntimeError("Flite voice could not be registered")
    utterance = bind(lib, "flite_synth_text", pointer, string, pointer)(text.encode(), voice)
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
        if not phones or abs(phones[-1][1] - seconds) > 0.08:
            raise RuntimeError("Phone timestamps do not match the audio")
        (folder / "speech.json").write_text(json.dumps(
            {"text": text, "voice": name, "seconds": seconds, "phones": phones},
            indent=2) + "\n")
    finally:
        bind(lib, "delete_utterance", None, pointer)(utterance)


if __name__ == "__main__":
    if sys.argv[1] == "--list":
        print(json.dumps(installed()))
    else:
        main(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "slt")
