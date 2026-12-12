#!/usr/bin/env python3
"""Render silent looping scene videos from the four owner-supplied scene images."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageOps

WIDTH, HEIGHT, FPS, SECONDS = 1280, 720, 24, 12
SCENES = ("polar-lights", "forest-sunbeams", "turquoise-coast", "alpine-cloud-sea")


def ramp(lo, hi, values):
    span = np.clip((values - lo) / (hi - lo), 0, 1)
    return span * span * (3 - 2 * span)


def warp(pixels, x, y):
    x = np.clip(x, 0, WIDTH - 1.001)
    y = np.clip(y, 0, HEIGHT - 1.001)
    left, top = x.astype(np.int32), y.astype(np.int32)
    dx, dy = (x - left).astype(np.float32)[..., None], (y - top).astype(np.float32)[..., None]
    upper = pixels[top, left] * (1 - dx) + pixels[top, left + 1] * dx
    lower = pixels[top + 1, left] * (1 - dx) + pixels[top + 1, left + 1] * dx
    return upper * (1 - dy) + lower * dy


def motion(scene, pixels, x, y):
    red, green, blue = np.moveaxis(pixels / 255, -1, 0)
    light = (red + 2 * green + blue) / 4
    if scene == "polar-lights":
        sky = (1 - ramp(.57, .67, y)) * ramp(.12, .48, light)
        glow = sky * ramp(.08, .3, np.maximum(green, blue) - red)
        return sky, glow, (12, 9), (10 * x + 17 * y, 19 * x - 11 * y, 22 * x + 12 * y), .15
    if scene == "forest-sunbeams":
        rays = ramp(.06, .25, red - blue) * ramp(.24, .69, light)
        return rays, rays, (3, 5), (12 * x - 18 * y, 19 * x + 14 * y, 22 * (x - .4 * y)), .17
    if scene == "turquoise-coast":
        water = ramp(.36, .44, y) * ramp(.045, .18, blue - red) * ramp(.07, .19, green - red)
        return water, water, (8, 6), (19 * x + 13 * y, 11 * x + 42 * y, 23 * x + 66 * y), .115
    mist = ramp(.38, .62, y) * ramp(.15, .55, light) * (1 - ramp(.06, .17, red - blue))
    return mist, mist, (25, 8), (9 * x + 7 * y, 17 * x + 8 * y, 15 * x - 16 * y), .125


def render(job):
    scene, source, directory = job
    with Image.open(source) as image:
        poster = ImageOps.fit(image.convert("RGB"), (WIDTH, HEIGHT), Image.Resampling.LANCZOS)
    poster.save(directory / f"{scene}.webp", quality=83, method=6)
    pixels = np.asarray(poster, dtype=np.float32)
    y, x = np.indices((HEIGHT, WIDTH), dtype=np.float32)
    mask, light, strength, waves, intensity = motion(scene, pixels, x / WIDTH, y / HEIGHT)
    fps = str(FPS)
    with subprocess.Popen(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo",
         "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}", "-r", fps, "-i", "-",
         "-an", "-c:v", "libx264", "-threads", "3", "-preset", "fast", "-crf", "25",
         "-profile:v", "main", "-level:v", "3.1", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", str(directory / f"{scene}.mp4")],
        stdin=subprocess.PIPE,
    ) as encoder:
        assert encoder.stdin is not None
        with encoder.stdin as stream:
            for index in range(FPS * SECONDS):
                phase = (2 * np.pi * index) / (FPS * SECONDS)
                frame = warp(pixels, x + mask * strength[0] * np.sin(waves[0] + phase),
                             y + mask * strength[1] * np.sin(waves[1] - phase))
                exposure = 1 + light * intensity * np.sin(waves[2] + phase * 2)
                stream.write(np.clip(frame * exposure[..., None], 0, 255).astype(np.uint8).tobytes())
        if encoder.wait() != 0:
            raise RuntimeError(f"Unable to encode {scene}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("images", type=Path, nargs=4, help="Aurora, forest, coast and mountains, in that order")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(render, zip(SCENES, args.images, (args.output,) * len(SCENES))))


if __name__ == "__main__":
    main()
