import type { ReactNode } from "react";

/* The lamp's cord, used wherever something has an order: checkout steps, an
   order's journey, a setup's versions. */

export function CordSteps({
  steps,
  current,
  label = "Checkout progress",
}: {
  steps: string[];
  current: number;
  label?: string;
}) {
  return (
    <ol className="cord-steps" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step}
          data-state={
            index < current ? "done" : index === current ? "now" : "next"
          }
          aria-current={index === current ? "step" : undefined}
        >
          {step}
          {index < current && <span className="sr-only"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

export function CordTimeline({
  entries,
}: {
  entries: {
    key: string;
    title: string;
    at?: string;
    text?: ReactNode;
    ahead?: boolean;
  }[];
}) {
  return (
    <ol className="cord-list">
      {entries.map((entry, index) => (
        <li
          key={entry.key}
          data-ahead={entry.ahead || undefined}
          data-now={
            (!entry.ahead &&
              (index === entries.length - 1 || entries[index + 1].ahead)) ||
            undefined
          }
        >
          <div>
            <strong>{entry.title}</strong>
            {entry.at && (
              <time dateTime={entry.at}>
                {new Date(entry.at).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </time>
            )}
            {entry.text &&
              (typeof entry.text === "string" ? (
                <p>{entry.text}</p>
              ) : (
                entry.text
              ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
