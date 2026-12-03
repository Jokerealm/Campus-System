export type Figure = { file: string; alt: string };

const images = import.meta.glob<string>("../../backend/app/curriculum_data/figures/*.png", {
  eager: true, import: "default", query: "?url",
});

export function CurriculumFigure({ figure }: { figure?: Figure }) {
  if (!figure) return null;
  const src = images["../../backend/app/curriculum_data/figures/" + figure.file];
  return src ? <img src={src} alt={figure.alt} loading="lazy" style={{display: "block", width: "min(100%, 440px)", height: "auto", margin: "12px auto"}}/> : null;
}
