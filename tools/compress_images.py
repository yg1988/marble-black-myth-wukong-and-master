#!/usr/bin/env python3
"""
压缩 d:\\code\\game\\images 目录下的 PNG/JPG 图片：
- JPG: quality/optimize/progressive，保留 EXIF
- PNG: optimize，无损；可选 quantize 降色（默认关闭，避免影响透明图）
- 可选最大宽高限制（超出则等比缩小）
- 仅当压缩后更小才覆盖；支持 --dry-run 和 --backup
"""

import argparse
import os
import sys
from pathlib import Path
from typing import Tuple, Optional

try:
    from PIL import Image
except ImportError:
    print("缺少 Pillow，请先安装：py -m pip install --upgrade pillow")
    sys.exit(1)

SUPPORTED_EXT = {'.png', '.jpg', '.jpeg'}

def human(n: int) -> str:
    for unit in ['B', 'KB', 'MB', 'GB']:
        if n < 1024:
            return f"{n:.0f}{unit}"
        n /= 1024
    return f"{n:.1f}TB"

def resize_if_needed(img: Image.Image, max_w: Optional[int], max_h: Optional[int]) -> Image.Image:
    if not max_w and not max_h:
        return img
    w, h = img.size
    mw = max_w or w
    mh = max_h or h
    if w <= mw and h <= mh:
        return img
    # 等比缩放到不超过 (mw, mh)
    img2 = img.copy()
    img2.thumbnail((mw, mh), Image.LANCZOS)
    return img2

def save_temp(img: Image.Image, fmt: str, tmp_path: Path, **save_kwargs) -> Optional[int]:
    try:
        # 保留 EXIF（仅 JPG 有意义）
        if fmt.upper() in ('JPEG', 'JPG'):
            exif = img.info.get('exif')
            if exif:
                save_kwargs.setdefault('exif', exif)
        img.save(tmp_path, format=fmt, **save_kwargs)
        return tmp_path.stat().st_size
    except Exception as e:
        print(f"  [跳过候选] 保存临时文件失败: {e}")
        return None

def compress_one(path: Path, args) -> Tuple[int, int]:
    """
    返回 (original_size, final_size)。若失败，final_size 与 original_size 相等表示未改变。
    """
    orig_size = path.stat().st_size
    final_size = orig_size

    try:
        with Image.open(path) as im0:
            fmt = (im0.format or '').upper() or ('JPEG' if path.suffix.lower() in ('.jpg', '.jpeg') else 'PNG')
            # 新增：支持统一缩放比例（优先于最大宽高）
            if args.scale is not None:
                s = float(args.scale)
                w, h = im0.size
                new_w = max(1, int(w * s))
                new_h = max(1, int(h * s))
                img = im0.copy().resize((new_w, new_h), Image.LANCZOS)
            else:
                img = resize_if_needed(im0, args.max_width, args.max_height)
            tmp_candidates = []
            tmp1 = path.with_suffix(path.suffix + ".tmp1")
            tmp2 = path.with_suffix(path.suffix + ".tmp2")

            if fmt in ('JPG', 'JPEG'):
                # JPEG：必要时去除 alpha（铺白底）
                base = img
                if base.mode in ('RGBA', 'LA', 'P'):
                    bg = Image.new('RGB', base.size, (255, 255, 255))
                    if base.mode == 'P':
                        base = base.convert('RGBA')
                    bg.paste(base, mask=base.split()[-1] if base.mode in ('RGBA', 'LA') else None)
                    base = bg
                else:
                    base = base.convert('RGB')

                size1 = save_temp(
                    base, 'JPEG', tmp1,
                    optimize=True,
                    quality=args.quality_jpg,
                    progressive=True,
                    subsampling='4:2:0'
                )
                if size1:
                    tmp_candidates.append((tmp1, size1))
                else:
                    if tmp1.exists():
                        tmp1.unlink(missing_ok=True)

            elif fmt == 'PNG':
                # PNG 无损优化
                size1 = save_temp(img, 'PNG', tmp1, optimize=True)
                if size1:
                    tmp_candidates.append((tmp1, size1))
                else:
                    if tmp1.exists():
                        tmp1.unlink(missing_ok=True)

                # 可选：降色（无透明更稳妥）
                if args.png_quantize and args.png_quantize > 0:
                    has_alpha = (img.mode in ('RGBA', 'LA')) or ('transparency' in img.info)
                    if not has_alpha or args.allow_alpha_quantize:
                        try:
                            qimg = img.convert('RGB').quantize(colors=args.png_quantize, method=Image.MEDIANCUT)
                            size2 = save_temp(qimg, 'PNG', tmp2, optimize=True)
                            if size2:
                                tmp_candidates.append((tmp2, size2))
                            else:
                                if tmp2.exists():
                                    tmp2.unlink(missing_ok=True)
                        except Exception as e:
                            print(f"  [跳过候选] PNG quantize 失败: {e}")
            else:
                # 其他格式不处理
                return (orig_size, final_size)

            if not tmp_candidates:
                return (orig_size, final_size)

            # 选择最小的候选
            best_tmp, best_size = min(tmp_candidates, key=lambda t: t[1])

            if args.dry_run:
                # 仅打印，不覆盖
                print(f"DRY-RUN {path.name}: {human(orig_size)} -> {human(best_size)} ({(orig_size - best_size) / max(1, orig_size) * 100:.1f}%)")
                # 清理临时文件
                for p, _ in tmp_candidates:
                    if p.exists():
                        p.unlink(missing_ok=True)
                return (orig_size, orig_size)

            if best_size < orig_size:
                if args.backup and not path.with_suffix(path.suffix + ".bak").exists():
                    bak = path.with_suffix(path.suffix + ".bak")
                    try:
                        path.replace(bak)
                    except Exception as e:
                        print(f"  [警告] 无法创建备份 {bak.name}: {e}")
                        # 如果无法备份，仍尝试覆盖

                # 用最佳候选覆盖原文件
                try:
                    # 若备份已生成，则原文件已被移走，需要把临时文件移动到原始路径
                    if path.exists():
                        # 原文件仍在：先删除原，再移动
                        path.unlink(missing_ok=True)
                    best_tmp.replace(path)
                    final_size = best_size
                    print(f"OK  {path.name}: {human(orig_size)} -> {human(final_size)} (-{human(orig_size - final_size)})")
                except Exception as e:
                    print(f"  [失败] 覆盖 {path.name} 失败: {e}")
            else:
                # 不值得替换
                print(f"SKIP {path.name}: 无明显收益 ({human(orig_size)} -> {human(best_size)})")
                # 清理临时文件
                for p, _ in tmp_candidates:
                    if p.exists():
                        p.unlink(missing_ok=True)

            return (orig_size, final_size)

    except Exception as e:
        print(f"[错误] 处理 {path} 失败：{e}")

    return (orig_size, final_size)

def main():
    parser = argparse.ArgumentParser(description="压缩 images 目录下的 PNG/JPG 图片")
    parser.add_argument("--dir", default=r"d:\code\game\images", help="要处理的目录（默认：d:\\code\\game\\images）")
    parser.add_argument("--quality-jpg", type=int, default=85, help="JPEG 质量（默认 85，范围 1-95）")
    parser.add_argument("--png-quantize", type=int, default=0, help="PNG 降色的最大颜色数（0 表示关闭；建议 128/256）")
    parser.add_argument("--allow-alpha-quantize", action="store_true", help="允许对带透明的 PNG 进行降色（可能出现边缘锯齿/晕边）")
    parser.add_argument("--max-width", type=int, default=None, help="最大宽度（超过则等比缩小；默认不限制）")
    parser.add_argument("--max-height", type=int, default=None, help="最大高度（超过则等比缩小；默认不限制）")
    parser.add_argument("--scale", type=float, default=None, help="统一缩放比例（例如 0.25 表示缩成 1/4）")
    parser.add_argument("--dry-run", action="store_true", help="仅查看可节省空间，实际不写入")
    parser.add_argument("--backup", action="store_true", help="覆盖前创建 .bak 备份（首次覆盖）")
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    if not root.exists() or not root.is_dir():
        print(f"目录不存在：{root}")
        sys.exit(2)

    print(f"开始压缩：{root}")
    total_orig = 0
    total_final = 0
    count = 0

    for dirpath, _, filenames in os.walk(root):
        for name in filenames:
            p = Path(dirpath) / name
            if p.suffix.lower() not in SUPPORTED_EXT:
                continue
            if p.name.lower() == "game.js":
                # 明确跳过 images/game.js
                continue
            o, f = compress_one(p, args)
            total_orig += o
            total_final += f
            count += 1

    saved = total_orig - total_final
    print(f"\n完成：处理 {count} 张图片，总计节省 {human(saved)}（{human(total_orig)} -> {human(total_final)}）")

if __name__ == "__main__":
    main()