"""Write a local WAV and synchronized IPA events using the eSpeak NG C API."""
import ctypes as c
from ctypes.util import find_library
import json
import os
from pathlib import Path
import sys
import wave


class EventId(c.Union):
    _fields_ = [("number", c.c_int), ("name", c.c_void_p), ("ipa", c.c_char * 8)]


class Event(c.Structure):
    _fields_ = [("type", c.c_int), ("identifier", c.c_uint), ("position", c.c_int),
                ("length", c.c_int), ("ms", c.c_int), ("sample", c.c_int),
                ("data", c.c_void_p), ("id", EventId)]


def main(directory, voice):
    text = sys.stdin.read(601).strip()
    if not text or len(text) > 600:
        raise ValueError("Invalid speech line")
    path = os.environ.get("WANDERER_ESPEAK_LIBRARY") or find_library("espeak-ng")
    if not path:
        raise RuntimeError("Missing eSpeak NG library")
    lib = c.CDLL(path)
    lib.espeak_Initialize.argtypes = [c.c_int, c.c_int, c.c_char_p, c.c_int]
    rate = lib.espeak_Initialize(2, 0, None, 0x8003)
    lib.espeak_SetVoiceByName.argtypes = [c.c_char_p]
    if rate <= 0 or lib.espeak_SetVoiceByName(voice.encode("ascii")) != 0:
        raise RuntimeError("Configured voice is unavailable")
    callback_type = c.CFUNCTYPE(c.c_int, c.POINTER(c.c_short), c.c_int, c.POINTER(Event))
    audio, phones = bytearray(), []

    @callback_type
    def receive(wav, samples, events):
        if wav and samples > 0:
            if len(audio) + samples * 2 > rate * 2 * 60:
                return 1
            audio.extend(c.string_at(wav, samples * 2))
        i = 0
        while events and events[i].type:
            event = events[i]
            if event.type == 7:
                phones.append([event.ms / 1000.0, bytes(event.id.ipa).decode("utf-8", "replace")])
            i += 1
        return 0

    lib.espeak_SetSynthCallback.argtypes = [callback_type]
    lib.espeak_SetSynthCallback(receive)
    lib.espeak_SetSynthCallback.restype = None
    lib.espeak_Synth.argtypes = [c.c_char_p, c.c_size_t, c.c_uint, c.c_int, c.c_uint,
                                 c.c_uint, c.POINTER(c.c_uint), c.c_void_p]
    encoded = text.encode("utf-8")
    # UTF-8, plain text only; SSML and external audio are not enabled.
    if lib.espeak_Synth(encoded, len(encoded) + 1, 0, 1, 0, 1, None, None) != 0:
        raise RuntimeError("Speech synthesis failed")
    if not audio or not phones or len(audio) >= rate * 2 * 60:
        raise RuntimeError("Speech or phoneme timing missing")
    with wave.open(str(directory / "voice.wav"), "wb") as target:
        target.setparams((1, 2, rate, 0, "NONE", ""))
        target.writeframes(audio)
    (directory / "phones.json").write_text(json.dumps({"events": phones, "seconds": len(audio) / (2 * rate)}))
    lib.espeak_Terminate()


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2])
