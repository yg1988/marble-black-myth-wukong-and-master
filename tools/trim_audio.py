#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
将音频文件按比例截断（trim），默认保留前半段（0.5 倍时长）。
依赖：ffmpeg / ffprobe（需安装并加入 PATH）
用法示例：
  py d:\code\game\tools\trim_audio.py --input d:\code\game\audio\快救师傅广告片配乐.mp3
可选参数：
  --ratio 0.5         保留的时长比例（0-1之间），默认 0.5
  --output <path>     输出文件路径（默认与输入同目录，文件名加 _trim 后缀）
  --stream-copy       使用音频流复制（不重编码，速度快，质量无损；失败时自动回退到重编码）
"""

import argparse
import os
import sys
import subprocess
import shutil
from pathlib import Path
import struct

def ensure_tools():
    ffprobe = shutil.which("ffprobe")
    ffmpeg = shutil.which("ffmpeg")
    if not ffprobe or not ffmpeg:
        print("缺少 ffmpeg/ffprobe，请先安装并将其加入 PATH。下载：https://ffmpeg.org/")
        print("可选：安装后在系统环境变量中添加 ffmpeg 的 bin 路径。")
        sys.exit(1)
    return ffprobe, ffmpeg

def get_duration_seconds(ffprobe: str, input_path: Path) -> float:
    cmd = [
        ffprobe,
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(input_path)
    ]
    try:
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        s = res.stdout.decode(errors="ignore").strip()
        return float(s)
    except Exception as e:
        print(f"[错误] 读取音频时长失败：{e}")
        print(f"stderr: {res.stderr.decode(errors='ignore') if 'res' in locals() else ''}")
        sys.exit(2)

def try_ffmpeg_trim(ffmpeg: str, input_path: Path, output_path: Path, seconds: float, stream_copy: bool) -> bool:
    # 优先尝试流复制（不重编码）
    if stream_copy:
        cmd_copy = [
            ffmpeg, "-y",
            "-i", str(input_path),
            "-t", f"{seconds:.3f}",
            "-c:a", "copy",
            str(output_path)
        ]
        try:
            subprocess.run(cmd_copy, check=True)
            return True
        except Exception as e:
            print(f"[提示] 流复制失败，将回退到重编码：{e}")

    # 回退：重编码到 mp3（libmp3lame），码率可按需调整
    cmd_encode = [
        ffmpeg, "-y",
        "-i", str(input_path),
        "-t", f"{seconds:.3f}",
        "-vn",
        "-c:a", "libmp3lame",
        "-b:a", "192k",
        str(output_path)
    ]
    try:
        subprocess.run(cmd_encode, check=True)
        return True
    except Exception as e:
        print(f"[错误] ffmpeg 重编码失败：{e}")
        return False

def slice_mp3_by_frames(input_path: Path, output_path: Path, ratio: float) -> bool:
    def decode_synchsafe(b: bytes) -> int:
        return ((b[0] & 0x7F) << 21) | ((b[1] & 0x7F) << 14) | ((b[2] & 0x7F) << 7) | (b[3] & 0x7F)

    def id3v2_header_len(data: bytes) -> int:
        # ID3v2 header: 10 bytes, with 4 synchsafe size bytes at offset 6..9
        if len(data) >= 10 and data[:3] == b'ID3':
            size = decode_synchsafe(data[6:10])
            return 10 + size
        return 0

    BITRATE_MPEG1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
    BITRATE_MPEG2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
    SRATES = {
        3: [44100, 48000, 32000, 0],  # MPEG1
        2: [22050, 24000, 16000, 0],  # MPEG2
        0: [11025, 12000, 8000, 0],   # MPEG2.5
    }

    data = input_path.read_bytes()
    head_len = id3v2_header_len(data)
    id3v2 = data[:head_len] if head_len > 0 else b''
    i = head_len
    n = len(data)
    frames = []
    version_for_coeff = None  # 3=MPEG1, 2=MPEG2, 0=MPEG2.5
    srate_first = None

    while i + 4 <= n:
        b1 = data[i]
        b2 = data[i + 1]
        # Sync check: 0xFFE
        if b1 == 0xFF and (b2 & 0xE0) == 0xE0:
            version_id = (b2 >> 3) & 0x03   # 00=2.5, 01=reserved, 10=2, 11=1
            layer = (b2 >> 1) & 0x03        # 01 = Layer III
            if layer != 0x01 or version_id == 0x01:
                i += 1
                continue
            b3 = data[i + 2]
            bitrate_idx = (b3 >> 4) & 0x0F
            srate_idx = (b3 >> 2) & 0x03
            padding = (b3 >> 1) & 0x01

            # Map version to our table keys
            if version_id == 0x03:  # MPEG1
                ver_key = 3
                bitrate_kbps = BITRATE_MPEG1_L3[bitrate_idx]
                coeff = 144000
                samples_per_frame = 1152
            elif version_id == 0x02:  # MPEG2
                ver_key = 2
                bitrate_kbps = BITRATE_MPEG2_L3[bitrate_idx]
                coeff = 72000
                samples_per_frame = 576
            elif version_id == 0x00:  # MPEG2.5
                ver_key = 0
                bitrate_kbps = BITRATE_MPEG2_L3[bitrate_idx]
                coeff = 72000
                samples_per_frame = 576
            else:
                i += 1
                continue

            if srate_idx == 0x03 or bitrate_kbps == 0:
                i += 1
                continue

            srate = SRATES[ver_key][srate_idx]
            if srate == 0:
                i += 1
                continue

            frame_len = int((coeff * bitrate_kbps) // srate + padding)
            if frame_len <= 0 or i + frame_len > n:
                i += 1
                continue

            if version_for_coeff is None:
                version_for_coeff = ver_key
                srate_first = srate

            frames.append((i, frame_len, samples_per_frame, srate))
            i += frame_len
        else:
            i += 1

    if not frames:
        print("[错误] 未能解析到有效的 MP3 帧，无法进行切片。")
        return False

    total_frames = len(frames)
    target_frames = max(1, int(total_frames * ratio))
    # 组装输出：保留 ID3v2（若存在）+ 前 target_frames 帧
    out = bytearray()
    out += id3v2
    kept = 0
    for idx in range(target_frames):
        start, flen, _, _ = frames[idx]
        out += data[start:start + flen]
        kept += 1

    output_path.write_bytes(out)

    # 简单报告
    samples = frames[0][2]
    srate_used = frames[0][3]
    per_frame_sec = samples / float(srate_used)
    total_sec = total_frames * per_frame_sec
    kept_sec = kept * per_frame_sec
    print(f"[完成] 已保留 {kept}/{total_frames} 帧 ≈ {kept_sec:.3f}s / {total_sec:.3f}s，输出：{output_path}")
    return True

def main():
    parser = argparse.ArgumentParser(description="按比例截断（trim）音频文件")
    parser.add_argument("--input", required=True, help="输入音频文件路径（例如 d:\\code\\game\\audio\\快救师傅广告片配乐.mp3）")
    parser.add_argument("--output", default=None, help="输出文件路径（默认与输入同目录，文件名加 _trim 后缀）")
    parser.add_argument("--ratio", type=float, default=0.5, help="保留的时长比例（0-1之间），默认 0.5")
    parser.add_argument("--stream-copy", action="store_true", help="使用流复制（不重编码），失败时自动回退到重编码")
    args = parser.parse_args()

    # 不再强制要求 ffmpeg/ffprobe
    # ffprobe, ffmpeg = ensure_tools()

    in_path = Path(args.input).resolve()
    if not in_path.exists():
        print(f"[错误] 输入文件不存在：{in_path}")
        sys.exit(3)

    if args.output:
        out_path = Path(args.output).resolve()
    else:
        stem = in_path.stem + "_trim"
        out_path = in_path.with_name(stem + in_path.suffix)

    ratio = float(args.ratio)
    if not (0.0 < ratio <= 1.0):
        print("[错误] ratio 必须在 (0, 1] 区间，例如 0.5")
        sys.exit(4)

    ok = slice_mp3_by_frames(in_path, out_path, ratio)
    if not ok:
        sys.exit(5)

    if out_path.exists() and out_path.stat().st_size > 0:
        print(f"[完成] 已生成：{out_path}（大小 {out_path.stat().st_size} 字节）")
    else:
        print("[警告] 输出文件未生成或大小为 0")

if __name__ == "__main__":
    main()