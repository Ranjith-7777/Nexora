import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import { specLabel, specValue, type FitReport } from "./commerce";
import { Icon } from "./icons";

const words = {
  compatible: "Fits",
  incompatible: "Does not fit",
  unknown: "Not confirmed",
  not_checked: "Nothing to check",
} as const;

export function FitBadge({ status }: { status: FitReport["status"] }) {
  return (
    <span className={`fit-badge ${status}`}>
      <Icon
        name={
          status === "compatible"
            ? "check"
            : status === "incompatible"
              ? "close"
              : "question"
        }
        size={16}
      />
      {words[status]}
    </span>
  );
}

/** Every pair that was checked, with the published values behind the answer. */
export function FitFindings({ report }: { report: FitReport }) {
  if (!report.findings.length)
    return (
      <p className="text-soft">
        No fit rule covers these products together, so nothing was checked.
      </p>
    );
  return (
    <ul className="findings">
      {report.findings.map((finding, index) => (
        <li key={`${finding.rule}-${index}`} className={finding.status}>
          <FitBadge status={finding.status} />
          <div>
            <p>{finding.explanation}</p>
            <dl>
              {finding.items.flatMap((item) =>
                Object.entries(item.values).map(([key, value]) => (
                  <div key={`${item.id}-${key}`}>
                    <dt>
                      {item.name}, {specLabel(key).toLowerCase()}
                    </dt>
                    <dd>
                      {value === null || value === ""
                        ? "Not published"
                        : specValue(key, String(value))}
                    </dd>
                  </div>
                )),
              )}
            </dl>
            {finding.missing.length > 0 && (
              <p className="text-sm text-soft">
                Missing from the listing:{" "}
                {finding.missing
                  .map((key) => specLabel(key.split(".").at(-1)!).toLowerCase())
                  .join(", ")}
                . Ask the seller before you buy.
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function useFit(ids: string[], owned: boolean) {
  const key = ids.length ? JSON.stringify([ids, owned]) : "";
  const [state, setState] = useState<{
    key: string;
    report?: FitReport;
    error?: string;
  }>({ key: "" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const [product_ids, include_owned] = JSON.parse(key);
    void api<FitReport>("/compatibility/check", "POST", {
      product_ids,
      include_owned,
    }).then(
      (report) => live && setState({ key, report }),
      (failure: unknown) =>
        live && setState({ key, error: errorMessage(failure) }),
    );
    return () => {
      live = false;
    };
  }, [key, round]);
  return {
    report: state.key === key ? state.report : undefined,
    error: state.key === key ? state.error : undefined,
    loading: Boolean(key) && state.key !== key,
    retry: () => setRound((value) => value + 1),
  };
}

export function OwnedHint() {
  return (
    <p className="text-sm text-soft">
      <Link className="text-link" to="/owned">
        Record what you own
      </Link>{" "}
      to check against your current PC.
    </p>
  );
}
