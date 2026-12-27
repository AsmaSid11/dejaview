import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const MODULES = [
  ["Time Machine", "/"],
  ["Any Place", "/what-was-here"],
  ["Lost Lakes", "/disappeared"],
  ["City Today", "/invisible-city"],
  ["Stories", "/stories"],
  ["What If?", "/scenarios"],
] as const;

const map = (page: Page) => page.locator("canvas.maplibregl-canvas").first();
const onPhone = () => test.info().project.name === "phone";

async function openPanel(page: Page) {
  await expect(
    page
      .getByTestId("open-panel")
      .or(page.getByRole("heading", { level: 1 }))
      .first(),
  ).toBeVisible();
  if (onPhone()) await page.getByTestId("open-panel").click();
}

for (const [name, path] of MODULES) {
  test(`${name} opens, is accessible and logs no errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(path);
    await expect(map(page)).toBeVisible();
    await expect(page).toHaveTitle(`${name} · DejaView`);
    await openPanel(page);
    await expect(page.locator(".skeleton")).toHaveCount(0);
    // Let the panels finish fading in: axe measures contrast as it is on screen.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });
}

test("a missing basemap names the command that builds it", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("The basemap has not been built on this machine")).toBeVisible();
  await expect(page.getByText("just tiles-basemap").first()).toBeVisible();
});

test("clicking the map asks what is there and says what is missing", async ({ page }) => {
  await page.goto("/what-was-here");
  await expect(map(page)).toBeVisible();
  const size = page.viewportSize()!;
  const answer = page.waitForResponse((r) => r.url().includes("/inspect"));
  await page.mouse.click(size.width * 0.5, size.height * 0.2);
  expect((await answer).ok()).toBe(true);
  // Without map data the answer is an honest "can't tell", with the reasons one tap away.
  await expect(page.getByText("We can't tell what was here.")).toBeVisible();
  const card = page.getByRole("article");
  await expect(card.getByText("What we don’t have")).toBeHidden();
  await card.getByText("How do we know?").click();
  await expect(card.getByText("What we don’t have")).toBeVisible();
});

test("the growth film has one clear headline and keeps the layers tucked away", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  // Without map data the layers are listed as text with the reason, not as switches.
  await expect(page.getByTestId("unavailable-water")).toBeHidden();
  if (onPhone()) await page.getByTestId("open-panel").click();
  await page.getByText("Map layers").click();
  await expect(page.getByTestId("unavailable-water")).toBeVisible();
});

test("the keyboard reaches a module and opens it", async ({ page }) => {
  test.skip(onPhone(), "keyboard check runs on desktop");
  await page.goto("/");
  const link = page.getByRole("link", { name: "What If?" });
  for (let i = 0; i < 12 && !(await link.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/scenarios/);
});

test("the About page credits the data and leads back to the map", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByRole("heading", { name: "Where every number comes from" })).toBeVisible();
  await expect(page.getByText("© OpenStreetMap contributors").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /ESA WorldCover/ })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("link", { name: "Back to the map" }).click();
  await expect(map(page)).toBeVisible();
});

test("an unreachable API is reported and recovers", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("The DejaView API is not reachable", { exact: true })).toBeVisible();
  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(map(page)).toBeVisible();
});

test("if the map cannot load, the rest of the app still works", async ({ page }) => {
  test.skip(onPhone(), "the panel is behind a button on phones");
  await page.route("**/assets/MapView-*.js", (route) => route.abort());
  await page.goto("/stories");
  await expect(page.getByRole("alert")).toContainText("The map stopped working");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
