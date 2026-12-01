/** 把实验画布录成 webm（浏览器端 MediaRecorder，无需后端渲染） */
export interface Recording {
  stop(): Promise<Blob>;
  cancel(): void;
}

export function startRecording(canvas: HTMLCanvasElement, fps = 30): Recording | null {
  if (!canvas.captureStream || typeof MediaRecorder === 'undefined') return null;
  const stream = canvas.captureStream(fps);
  const types = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : undefined);
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const finished = new Promise<Blob>((resolve) => {
    rec.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(new Blob(chunks, { type: rec.mimeType || 'video/webm' }));
    };
  });
  rec.start(200);
  const stop = () => {
    if (rec.state !== 'inactive') rec.stop();
    return finished;
  };
  return { stop, cancel: () => { void stop(); } };
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 导出实验当前画面为 PNG（教师做课件/讲义最常用） */
export function snapshot(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (blob) download(blob, filename);
  }, 'image/png');
}

/** 导出数据为 CSV（带 BOM，Excel 中文不乱码） */
export function downloadCsv(rows: (string | number)[][], filename: string) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), filename);
}
