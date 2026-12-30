import { Link } from "react-router-dom";
import {
  plural,
  useRemote,
  type Browse,
  type Category,
  type Product,
  type SavedList,
  small,
} from "./commerce";
import { useMeta } from "./meta";
import { PartArt } from "./parts";
import { Loading, RecentRow } from "./products";
import { useShopper } from "./shopper";
import { Story } from "./Story";
import { Tuner } from "./Tuner";
import "./home.css";

function Half({
  domain,
  categories,
}: {
  domain: "pc" | "home";
  categories: Category[];
}) {
  // One real product stands for each category.
  const faces = useRemote<Browse>(
    `/catalog/products?domain=${domain}&available=true&size=48&sort=rating`,
  );
  const face = new Map<string, Product>();
  for (const product of faces.data?.items ?? [])
    if (!face.has(product.category) && product.images[0])
      face.set(product.category, product);
  const pc = domain === "pc";
  return (
    <div className="half">
      <div className="half-head">
        <h2>{pc ? "For the desk" : "For the room"}</h2>
        <Link className="text-link" to={pc ? "/pcs" : "/furniture"}>
          {pc ? "All PC parts" : "All furniture"}
        </Link>
      </div>
      <ul className="category-wall">
        {categories.map((entry) => {
          const image = face.get(entry.slug)?.images[0];
          return (
            <li key={entry.slug}>
              <Link to={`/shop?category=${entry.slug}`}>
                <span className="category-face">
                  {image ? (
                    <img src={small(image.url)} alt="" loading="lazy" />
                  ) : (
                    <PartArt category={entry.slug} domain={domain} />
                  )}
                </span>
                <strong>{entry.name}</strong>
                <span className="text-soft">
                  {plural(entry.products ?? 0, "product")}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Takes a returning shopper back to a setup they kept. */
function Resume() {
  const { signedIn, ready, setups } = useShopper();
  const lists = useRemote<SavedList[]>(ready && signedIn ? "/lists" : null);
  const mine = signedIn
    ? lists.data?.filter((list) => list.kind === "setup")[0]
    : setups.at(-1);
  if (!mine) return null;
  return (
    <div className="resume">
      <p>
        <strong className="text-xl">{mine.name}</strong>
        <br />
        {plural(mine.items.length, "item")} saved
      </p>
      <Link className="action" to="/saved">
        Continue this setup
      </Link>
    </div>
  );
}

function Departments() {
  const categories = useRemote<Category[]>("/catalog/categories");
  return (
    <section className="departments" id="departments" tabIndex={-1}>
      <div className="wrap">
        <Resume />
        {categories.data ? (
          (["pc", "home"] as const).map((domain) => (
            <Half
              key={domain}
              domain={domain}
              categories={categories.data!.filter(
                (entry) => entry.domain === domain,
              )}
            />
          ))
        ) : (
          <Loading
            variant="grid"
            error={categories.error}
            retry={categories.reload}
          />
        )}
        <RecentRow />
      </div>
    </section>
  );
}

export function HomePage() {
  useMeta({
    title: "Nexora",
    description:
      "Build your PC and bring the room together. Choose a part, set a budget, or start with a photo, and see what fits before you buy.",
    index: true,
  });
  return (
    <div className="home">
      <Story />
      <Departments />
      <Tuner />
      <section className="honest">
        <div className="wrap">
          <img
            src="/marketplace-cover.jpg"
            alt="Sunlit oak workspace with a custom PC and a leather chair"
            loading="lazy"
            width="1536"
            height="1024"
          />
          <div className="space-y-5">
            <h2>Nothing here costs real money</h2>
            <p>
              Nexora is a software engineering project. The demo sellers, their
              stock and their prices are made up, and checkout only simulates a
              payment.
            </p>
            <p>
              The checking is real. Fit, budget and delivery are worked out on
              the server from each product’s specifications.
            </p>
            <Link className="text-link" to="/help/demo">
              What is real and what is not
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
