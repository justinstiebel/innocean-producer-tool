// Shown at once while the page's data loads, so a click always answers.
export default function Loading() {
  return (
    <div className="stack-lg skeleton" aria-busy="true" aria-label="Loading">
      <div className="stack-sm">
        <div className="sk sk-title" />
        <div className="sk sk-line" style={{ width: "40%" }} />
      </div>
      <div className="sk sk-block" />
      <div className="sk sk-block" style={{ height: 160 }} />
    </div>
  );
}
