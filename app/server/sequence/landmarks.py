"""Offline landmark analysis of a server-created frame list. No model download."""
import json
import math
import os
import sys
from contextlib import ExitStack
from PIL import Image
import mediapipe as mp
import numpy as np

VISION = mp.tasks.vision


def detector(stack, kind, options, cls, **kwargs):
    path = os.environ.get("WANDERER_" + kind + "_MODEL")
    if not path:
        return None
    return stack.enter_context(cls.create_from_options(options(
        base_options=mp.tasks.BaseOptions(model_asset_path=path),
        running_mode=VISION.RunningMode.IMAGE, **kwargs)))


def process(row, face, hand, pose):
    # Work in the same normalized crop coordinates used by preview and export.
    with Image.open(row["path"]) as source:
        x, y, w, h = (row["crop"][key] for key in ("x", "y", "width", "height"))
        pic = source.convert("RGBA").crop((x, y, x + w, y + h))
    pic.thumbnail((960, 960), Image.Resampling.LANCZOS)
    bg = Image.new("RGB", pic.size, (127, 127, 127))
    bg.paste(pic, mask=pic.getchannel("A"))
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(bg)))
    out = {"hands": {}, "face": None, "pose": None}

    def xy(p):
        return [round(float(p.x), 6), round(float(p.y), 6)]

    def sample(at):
        px = min(bg.width - 1, max(0, round(at[0] * (bg.width - 1))))
        py = min(bg.height - 1, max(0, round(at[1] * (bg.height - 1))))
        return list(bg.getpixel((px, py)))

    if face:
        faces = face.detect(image).face_landmarks
        if len(faces) == 1:
            p = faces[0]
            left, right, top, bottom = (xy(p[i]) for i in (61, 291, 0, 17))
            eyes = [xy(p[i]) for i in (33, 263)]
            width = math.hypot((right[0]-left[0])*bg.width, (right[1]-left[1])*bg.height)
            center = [(top[i]+bottom[i]+left[i]+right[i])/4 for i in range(2)]
            if width >= 4:
                skin = [sample(xy(p[i])) for i in (187, 411, 205, 425)]
                out["face"] = {"mouth": center, "nose": xy(p[1]), "eyes": eyes,
                               "jaw": xy(p[152]), "width": width / bg.width,
                               "opening": math.hypot((top[0]-bottom[0])*bg.width,
                                                     (top[1]-bottom[1])*bg.height) / bg.height,
                               "angle": math.atan2((right[1]-left[1])*bg.height,
                                                   (right[0]-left[0])*bg.width),
                               "skin": [round(sum(v[c] for v in skin)/4) for c in range(3)],
                               "lip": sample(xy(p[0]))}
    if hand:
        result = hand.detect(image)
        for marks, categories in zip(result.hand_landmarks, result.handedness):
            if not categories or categories[0].score < 0.65:
                continue
            side = categories[0].category_name.lower()
            if side not in ("left", "right"):
                continue
            anchor = [round((float(marks[0].x)+float(marks[9].x))/2, 6),
                      round((float(marks[0].y)+float(marks[9].y))/2, 6)]
            if side in out["hands"]:
                out["hands"][side] = None
            else:
                out["hands"][side] = anchor
    if pose:
        bodies = pose.detect(image).pose_landmarks
        if len(bodies) == 1:
            out["pose"] = {str(i): xy(bodies[0][i]) for i in (11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)
                           if (bodies[0][i].visibility or 0) >= 0.65}
    return out


def main():
    rows = json.load(sys.stdin)
    if not isinstance(rows, list) or not 1 <= len(rows) <= 24:
        raise ValueError("Expected one to 24 approved frames")
    with ExitStack() as stack:
        face = detector(stack, "FACE", VISION.FaceLandmarkerOptions, VISION.FaceLandmarker, num_faces=2)
        hand = detector(stack, "HAND", VISION.HandLandmarkerOptions, VISION.HandLandmarker, num_hands=2)
        pose = detector(stack, "POSE", VISION.PoseLandmarkerOptions, VISION.PoseLandmarker, num_poses=2)
        print(json.dumps([process(row, face, hand, pose) for row in rows], allow_nan=False))


if __name__ == "__main__":
    main()
