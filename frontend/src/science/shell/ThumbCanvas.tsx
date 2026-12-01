import { useEffect, useRef } from 'react';
import type { SimDef } from '../lib/types';
import { defaults } from '../lib/types';
import { palette } from '../lib/theme';

/** 缩略图按“设计尺寸”绘制再整体缩放：模块里的字号/面板/间距都是固定像素，
 *  若直接按卡片像素（约 390×195）绘制，面板和文字必然互相压叠。 */
const DESIGN_W = 1200;
const DESIGN_H = 600;

export function ThumbCanvas({ def, theme }: { def: SimDef; theme: 'dark' | 'light' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = DESIGN_W;
    canvas.height = DESIGN_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const p = defaults(def);
    try {
      const inst = def.create(p);
      for (let i = 0; i < 80; i++) inst.step(0.018);
      inst.paint({ ctx, w: DESIGN_W, h: DESIGN_H, t: 1.44, p, pal: palette(theme), theme });
    } catch {
      ctx.fillStyle = palette(theme).panel;
      ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    }
  }, [def, theme]);
  return <canvas ref={ref} className="block h-full w-full" />;
}
