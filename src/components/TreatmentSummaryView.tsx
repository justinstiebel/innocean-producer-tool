import { BRIEF_FIT_LABELS, TOPIC_LABELS, type TreatmentSummary } from "@/lib/treatments";

// The full, neutral breakdown of one treatment.
export function TreatmentSummaryView({ s }: { s: TreatmentSummary }) {
  return (
    <div className="stack">
      <p className="logline">{s.logline}</p>
      {s.approach && <p className="brief-body">{s.approach}</p>}
      {s.sections.some((x) => x.points.length) && (
        <div className="topic-grid">
          {s.sections.filter((x) => x.points.length).map((x) => (
            <div key={x.topic} className="topic">
              <h3>{TOPIC_LABELS[x.topic]}</h3>
              <ul>{x.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
      {s.against_brief.length > 0 && (
        <div className="stack-sm">
          <h3 className="small" style={{ margin: 0 }}>Against the brief</h3>
          <div className="table-wrap">
            <table className="compare brief-fit">
              <thead>
                <tr><th scope="col">The brief asks for</th><th scope="col">The treatment</th><th scope="col">Match</th></tr>
              </thead>
              <tbody>
                {s.against_brief.map((row, i) => (
                  <tr key={i}>
                    <td>{row.brief_point}</td>
                    <td>{row.treatment}</td>
                    <td className={`fit ${row.fit}`}>{BRIEF_FIT_LABELS[row.fit]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {s.questions.length > 0 && (
        <div className="stack-sm">
          <h3 className="small" style={{ margin: 0 }}>To ask the director</h3>
          <ul className="flags">{s.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
