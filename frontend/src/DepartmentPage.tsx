import { Link } from "react-router-dom";
import {
  plural,
  useRemote,
  type Browse,
  type Category,
  type Product,
  small,
} from "./commerce";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { PartArt } from "./parts";
import { Loading, ProductRow, RecentRow } from "./products";

const copy = {
  pc: {
    title: "PC parts",
    text: "Processors to power supplies, with the sizes and sockets that decide whether they work together.",
    tasks: [
      { to: "/fit", title: "Will it fit?", text: "Check parts in pairs" },
      {
        to: "/build?plan=pc",
        title: "Build a PC to a budget",
        text: "Start from an amount",
      },
      {
        to: "/builder/pc",
        title: "Check a full build",
        text: "Every socket, connector and clearance",
      },
    ],
    rows: [
      ["graphics-cards", "Graphics cards"],
      ["cabinets", "Cases"],
      ["monitors", "Monitors"],
    ],
  },
  home: {
    title: "Furniture",
    text: "Desks, chairs, storage and light, with real sizes so you can place them before you buy.",
    tasks: [
      {
        to: "/builder/room",
        title: "Plan a room",
        text: "Place furniture on a floor plan",
      },
      {
        to: "/build?plan=desk",
        title: "Furnish a desk corner",
        text: "Desk, chair and light to a budget",
      },
      {
        to: "/harmony",
        title: "Do these go together?",
        text: "Compare colours and materials",
      },
    ],
    rows: [
      ["chairs", "Chairs"],
      ["tables", "Tables and desks"],
      ["lighting", "Lighting"],
    ],
  },
} as const;

function CategoryRow({ slug, title }: { slug: string; title: string }) {
  const items = useRemote<Browse>(
    `/catalog/products?category=${slug}&available=true&size=8`,
  );
  if (items.error) return <Loading error={items.error} retry={items.reload} />;
  return (
    <ProductRow
      title={title}
      items={items.data?.items ?? []}
      action={
        <Link className="text-link" to={`/shop?category=${slug}`}>
          See all {items.data ? items.data.total : ""}
        </Link>
      }
    />
  );
}

export function DepartmentPage({ domain }: { domain: "pc" | "home" }) {
  const text = copy[domain];
  useMeta({ title: text.title, description: text.text, index: true });
  const categories = useRemote<Category[]>("/catalog/categories");
  // One real product stands for each category.
  const faces = useRemote<Browse>(
    `/catalog/products?domain=${domain}&available=true&size=48&sort=rating`,
  );
  const face = new Map<string, Product>();
  for (const product of faces.data?.items ?? [])
    if (!face.has(product.category) && product.images[0])
      face.set(product.category, product);
  return (
    <section className="department">
      <header>
        <h1 className="nx-page-title">{text.title}</h1>
        <p>{text.text}</p>
      </header>
      {!categories.data ? (
        <Loading
          variant="grid"
          error={categories.error}
          retry={categories.reload}
        />
      ) : (
        <ul className="category-wall">
          {categories.data
            .filter((entry) => entry.domain === domain)
            .map((entry) => {
              const image = face.get(entry.slug)?.images[0];
              return (
                <li key={entry.slug}>
                  <Link to={`/shop?category=${entry.slug}`}>
                    <span className="category-face">
                      {image ? (
                        <img src={small(image.url)} alt="" />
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
      )}
      <ul className="tasks">
        {text.tasks.map((task) => (
          <li key={task.to}>
            <Link to={task.to}>
              <strong>{task.title}</strong>
              <span>{task.text}</span>
              <Icon name="right" />
            </Link>
          </li>
        ))}
      </ul>
      {text.rows.map(([slug, title]) => (
        <CategoryRow key={slug} slug={slug} title={title} />
      ))}
      <RecentRow />
    </section>
  );
}
