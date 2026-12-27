import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

let broken = true;
function Fragile() {
  if (broken) throw new Error("no such layer");
  return <p>Working</p>;
}

afterEach(() => vi.restoreAllMocks());

describe("ErrorBoundary", () => {
  it("contains a crash, says what failed and recovers on retry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken = true;
    render(
      <>
        <p>Rest of the app</p>
        <ErrorBoundary what="The map">
          <Fragile />
        </ErrorBoundary>
      </>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("The map stopped working");
    expect(screen.getByRole("alert")).toHaveTextContent("no such layer");
    expect(screen.getByText("Rest of the app")).toBeInTheDocument();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Working")).toBeInTheDocument();
  });

  it("clears when the reset key changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken = true;
    const view = (key: string) => (
      <ErrorBoundary what="This panel" resetKey={key}>
        <Fragile />
      </ErrorBoundary>
    );
    const { rerender } = render(view("a"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    broken = false;
    rerender(view("b"));
    expect(screen.getByText("Working")).toBeInTheDocument();
  });
});
