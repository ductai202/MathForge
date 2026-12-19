import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import Pending from "../src/pages/auth/Pending";
import { mockApi } from "./helpers";

describe("Pending page class name", () => {
  it("does not double the word 'lớp'", () => {
    mockApi();
    const router = createMemoryRouter([{ path: "/", element: <Pending /> }], { initialEntries: [{ pathname: "/", state: { className: "Lớp QA" } }] });
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Lớp QA")).toBeInTheDocument();
    expect(container.textContent).toContain("duyệt bạn vào Lớp QA.");
  });
});
