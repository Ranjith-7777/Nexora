import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "./api";
import { categoryName, price, type Product, small } from "./commerce";
import { Icon } from "./icons";
import { PartArt } from "./parts";

type Suggestions = {
  categories: { slug: string; name: string; domain: string }[];
  products: Pick<
    Product,
    "slug" | "name" | "category" | "from_price" | "images" | "domain"
  >[];
  total: number;
  recovery: { kind: string; query: string; total: number } | null;
};
type Option = { key: string; to: string };

const KEY = "nexora.searches";
function recent(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
function remember(value: string) {
  try {
    const rest = recent().filter(
      (entry) => entry.toLowerCase() !== value.toLowerCase(),
    );
    sessionStorage.setItem(KEY, JSON.stringify([value, ...rest].slice(0, 6)));
  } catch {
    // Without storage there is simply no recent list.
  }
}

export function SearchBox({
  large = false,
  className = "",
}: {
  large?: boolean;
  className?: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const applied =
    location.pathname === "/shop"
      ? (new URLSearchParams(location.search).get("q") ?? "")
      : "";
  const [text, setText] = useState(applied);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [found, setFound] = useState<{ for: string; data: Suggestions }>();
  const [history, setHistory] = useState<string[]>([]);
  const root = useRef<HTMLFormElement>(null);
  const id = useId();
  const typed = text.trim();

  useEffect(() => {
    setText(applied);
    setOpen(false);
  }, [applied, location.pathname]);

  useEffect(() => {
    if (!open || typed.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      void api<Suggestions>(`/catalog/suggest?q=${encodeURIComponent(typed)}`)
        .then((data) => live && setFound({ for: typed, data }))
        // Suggestions are a shortcut. Search itself reports an outage.
        .catch(() => live && setFound(undefined));
    }, 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [typed, open]);

  const data = found && typed.length >= 2 ? found.data : undefined;
  const search = (value: string) =>
    `/shop?${new URLSearchParams({ q: value })}`;
  const recents = typed ? [] : history;
  const options: Option[] = [
    ...recents.map((value) => ({ key: `r-${value}`, to: search(value) })),
    ...(data?.recovery
      ? [{ key: "fix", to: search(data.recovery.query) }]
      : []),
    ...(data?.categories.map((entry) => ({
      key: `c-${entry.slug}`,
      to: `/shop?category=${entry.slug}`,
    })) ?? []),
    ...(data?.products.map((entry) => ({
      key: `p-${entry.slug}`,
      to: `/shop/${entry.slug}`,
    })) ?? []),
  ];
  const shown = open && options.length > 0;
  const option = (key: string) => {
    const index = options.findIndex((entry) => entry.key === key);
    return {
      id: `${id}-${index}`,
      role: "option",
      "aria-selected": index === active,
      tabIndex: -1,
      to: options[index].to,
      onMouseEnter: () => setActive(index),
      onClick: () => setOpen(false),
    };
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    setOpen(false);
    const chosen = options[active];
    if (shown && chosen) return navigate(chosen.to);
    if (typed) remember(typed);
    navigate(typed ? search(typed) : "/shop");
  }

  return (
    <form
      ref={root}
      role="search"
      className={`search ${large ? "search-large" : ""} ${className}`}
      onSubmit={submit}
      onBlur={(event) => {
        if (!root.current?.contains(event.relatedTarget as Node))
          setOpen(false);
      }}
    >
      <Icon name="search" className="search-glass" />
      <input
        type="search"
        name="q"
        value={text}
        maxLength={120}
        placeholder={large ? "Try “ATX case” or “oak desk”" : "Search"}
        aria-label="Search Nexora"
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={
          shown && active >= 0 ? `${id}-${active}` : undefined
        }
        autoComplete="off"
        onFocus={() => {
          setHistory(recent());
          setActive(-1);
          setOpen(true);
        }}
        onChange={(event) => {
          setText(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
          }
          if (!options.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const step = event.key === "ArrowDown" ? 1 : -1;
            const count = options.length + 1;
            setActive((value) => ((value + 1 + step + count) % count) - 1);
          }
        }}
      />
      <Link
        to="/discover?mode=image"
        className="search-camera"
        aria-label="Search with a photo"
        title="Search with a photo"
      >
        <Icon name="camera" />
      </Link>
      {large && (
        <button className="action search-go" type="submit">
          Search
        </button>
      )}
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label="Suggestions"
        hidden={!shown}
        className="search-list"
      >
        {shown && (
          <>
            {recents.length > 0 && (
              <div role="group" aria-label="Recent searches">
                <p className="search-head">Recent searches</p>
                {recents.map((value) => (
                  <Link key={value} {...option(`r-${value}`)}>
                    <Icon name="search" size={18} />
                    {value}
                  </Link>
                ))}
              </div>
            )}
            {data?.recovery && (
              <Link {...option("fix")}>
                <Icon name="search" size={18} />
                <span>
                  Search for <strong>{data.recovery.query}</strong> (
                  {data.recovery.total})
                </span>
              </Link>
            )}
            {data?.categories.map((entry) => (
              <Link key={entry.slug} {...option(`c-${entry.slug}`)}>
                <span className="search-thumb">
                  <PartArt
                    category={entry.slug}
                    domain={entry.domain as "pc" | "home"}
                  />
                </span>
                <span>
                  All <strong>{entry.name.toLowerCase()}</strong>
                </span>
              </Link>
            ))}
            {data?.products.map((entry) => (
              <Link key={entry.slug} {...option(`p-${entry.slug}`)}>
                <span className="search-thumb">
                  {entry.images[0] ? (
                    <img src={small(entry.images[0].url)} alt="" />
                  ) : (
                    <PartArt category={entry.category} domain={entry.domain} />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {entry.name}
                  <small>{categoryName(entry.category)}</small>
                </span>
                {entry.from_price && (
                  <span className="nx-num">{price(entry.from_price)}</span>
                )}
              </Link>
            ))}
          </>
        )}
      </div>
    </form>
  );
}
