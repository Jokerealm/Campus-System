import { useState } from "react";

export type Listening = { lang: string; audio: string; script?: string };

export function ListeningPlayer({ listening }: { listening: Listening }) {
  const [failed, setFailed] = useState("");
  return <div className="listening-player">
    <audio key={listening.audio} aria-label="听力材料" controls preload="none" src={listening.audio}
      style={{ display: "block", width: "min(100%, 320px)", marginBlock: 8 }}
      onError={() => setFailed(listening.audio)} onCanPlay={() => setFailed("")}/>
    {failed === listening.audio && <p role="status">音频加载失败，请刷新页面后重试。</p>}
    {listening.script && <details><summary>听力朗读稿</summary><p lang={listening.lang}>{listening.script}</p></details>}
  </div>;
}
