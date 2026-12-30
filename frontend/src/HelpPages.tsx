import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Page } from "./forms";
import { useMeta } from "./meta";

type Article = {
  title: string;
  summary: string;
  body: ReactNode;
};

const to = (path: string, text: string) => (
  <Link className="text-link" to={path}>
    {text}
  </Link>
);

/** Text the owner still has to supply before a real launch. */
function Missing({ children }: { children: ReactNode }) {
  return (
    <p className="missing">
      <strong>Not decided yet.</strong> {children}
    </p>
  );
}

const articles: Record<string, Article> = {
  delivery: {
    title: "Delivery",
    summary: "How long it takes, what express costs and where sellers deliver.",
    body: (
      <>
        <h2>How long it takes</h2>
        <p>
          Each seller gives a number of days for each product. The cart groups
          your items by seller and shows when each group arrives.
        </p>
        <h2>Express delivery</h2>
        <p>
          Some sellers offer express delivery for a fee. You choose it in the
          cart or at checkout, and the fee is added once for each seller.
        </p>
        <h2>Your PIN code</h2>
        <p>
          Enter your PIN code on a product page to see whether the seller
          delivers to you. Checkout checks it again with your address, and will
          not take an order a seller cannot deliver.
        </p>
        <h2>Following an order</h2>
        <p>
          Open {to("/orders", "your orders")} to see each step, the carrier and
          the tracking number.
        </p>
      </>
    ),
  },
  returns: {
    title: "Returns, replacements and refunds",
    summary: "When you can send something back and what happens next.",
    body: (
      <>
        <h2>When you can return something</h2>
        <p>
          Each seller sets its own number of days, counted from delivery. The
          product page and the cart show it before you buy, and your order keeps
          the terms you bought under even if the seller changes them later.
        </p>
        <h2>How to ask</h2>
        <ol>
          <li>Open the order in {to("/orders", "your orders")}.</li>
          <li>Choose “Return or replace”, then the item and the reason.</li>
          <li>The seller approves the request, or tells you why not.</li>
          <li>
            Once the seller has the item, it sends the refund or a replacement.
          </li>
        </ol>
        <h2>How much you get back</h2>
        <p>
          You get what you paid for the item, after any promotion was shared
          across the order. In this demo the refund is simulated, because no
          money was taken.
        </p>
        <h2>Cancelling</h2>
        <p>You can cancel an order yourself until the seller ships it.</p>
      </>
    ),
  },
  fit: {
    title: "How the fit check works",
    summary: "What “fits”, “does not fit” and “not known” mean.",
    body: (
      <>
        <h2>What is compared</h2>
        <p>
          The check compares published specifications: the processor socket, the
          memory type, the board size, the length of the graphics card, the
          height of the cooler and the power the parts need.
        </p>
        <h2>The three answers</h2>
        <dl>
          <dt>Fits</dt>
          <dd>Every measurement we need is published, and they agree.</dd>
          <dt>Does not fit</dt>
          <dd>Two published measurements disagree. We show both numbers.</dd>
          <dt>Not known</dt>
          <dd>
            A seller has not published a measurement we need. That is not a yes.
            We tell you which measurement is missing so you can ask.
          </dd>
        </dl>
        <p>Try it in {to("/fit", "Will it fit?")}</p>
      </>
    ),
  },
  demo: {
    title: "About this demo",
    summary: "What is real here and what is made up.",
    body: (
      <>
        <h2>What is made up</h2>
        <p>
          The sellers, products, stock and prices are invented. Reviews on
          Nexora are only shown when someone here wrote them. Product pictures
          are illustrations drawn for this project and are not to scale.
        </p>
        <p>
          Payment is simulated. Checkout asks which result you would like to
          see. No card is requested, no money moves, and nothing is delivered.
        </p>
        <h2>What is real</h2>
        <p>
          The accounts, carts, orders, returns and support requests are stored
          in a database. The fit check, the budget planner and the search run on
          the server from each product’s specifications.
        </p>
      </>
    ),
  },
  privacy: {
    title: "Privacy",
    summary: "What Nexora stores about you and for how long.",
    body: (
      <>
        <h2>What is stored</h2>
        <p>
          Your name, email and password (as a one-way hash), your addresses,
          cart, saved products, recently viewed products, orders, reviews and
          support requests.
        </p>
        <h2>Photos you search with</h2>
        <p>A photo is used for that one search and is not kept.</p>
        <h2>On your device</h2>
        <p>
          Two cookies keep you signed in. Before you sign in, your cart, saved
          products and recently viewed products stay in this browser. They move
          to your account when you sign in and are then removed from the
          browser. There are no advertising or tracking cookies.
        </p>
        <h2>Who can see it</h2>
        <p>
          A seller sees the orders placed with it, with the delivery address,
          and support requests about those orders. Nexora staff can see orders
          and support requests.
        </p>
        <Missing>
          The business owner has to name who is responsible for this data, how
          long it is kept, and how to ask for a copy or a deletion.
        </Missing>
      </>
    ),
  },
  terms: {
    title: "Terms",
    summary: "The rules for using this demonstration.",
    body: (
      <>
        <h2>This is not a shop</h2>
        <p>
          Nexora is a software project. An order here is not a contract, and
          nothing is sold, charged or delivered.
        </p>
        <h2>Fair use</h2>
        <p>
          Use your own account, do not enter real card numbers, and do not
          upload pictures of other people.
        </p>
        <Missing>
          A real launch needs terms of sale, the registered business name and
          address, a grievance contact and tax details. None of these exist yet.
        </Missing>
      </>
    ),
  },
  accessibility: {
    title: "Accessibility",
    summary:
      "How Nexora works with a keyboard, a screen reader or less motion.",
    body: (
      <>
        <h2>What to expect</h2>
        <ul>
          <li>
            Everything works with a keyboard, and focus is always visible.
          </li>
          <li>
            The moving scenes on the home page have the same content as text and
            links. You can skip them.
          </li>
          <li>
            If your device asks for less motion, the scenes stay still and pages
            change at once.
          </li>
          <li>Pages work at 200% zoom and on narrow screens.</li>
        </ul>
        <h2>The standard we test against</h2>
        <p>
          WCAG 2.2, level AA. We test with automated checks and with a keyboard.
          We have not had an outside audit.
        </p>
        <p>
          If something does not work for you, {to("/support", "tell support")}.
        </p>
      </>
    ),
  },
};

export function HelpPage() {
  useMeta({
    title: "Help centre",
    description:
      "Answers about delivery, returns, the fit check, privacy and this demonstration.",
    index: true,
  });
  return (
    <Page title="Help centre">
      <ul className="help-list">
        {Object.entries(articles).map(([slug, article]) => (
          <li key={slug}>
            <Link to={`/help/${slug}`}>
              <strong>{article.title}</strong>
              <span>{article.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8">
        Not here? {to("/support", "Ask support")}. You need to be signed in, so
        the answer reaches you.
      </p>
    </Page>
  );
}

export function HelpArticle() {
  const { topic = "" } = useParams();
  const article = Object.hasOwn(articles, topic) ? articles[topic] : undefined;
  useMeta({
    title: article?.title ?? "Help",
    description: article?.summary,
    index: Boolean(article),
  });
  return (
    <Page title={article?.title ?? "There is no such help page"}>
      {article && <div className="prose">{article.body}</div>}
      <Link className="text-link mt-8 inline-block" to="/help">
        All help pages
      </Link>
    </Page>
  );
}
