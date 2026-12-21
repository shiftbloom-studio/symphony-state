import React from "react";
import { act, render } from "@testing-library/react";
import { createConductor } from "../src/core/conductor";
import { defineSection } from "../src/core/section";
import { createAtomAdapter } from "../src/adapters/atom";
import { SymphonyDevTools } from "../src/devtools";
import { SymphonyProvider } from "../src/react";

it("DevTools panel mounts and follows changes", () => {
  const conductor = createConductor({
    sections: [defineSection({ key: "cart", source: createAtomAdapter({ items: 1 }) })],
    scheduler: "sync"
  });
  const { container } = render(
    <SymphonyProvider conductor={conductor}>
      <SymphonyDevTools />
    </SymphonyProvider>
  );
  expect(container).toHaveTextContent('{"items":1}');

  act(() =>
    conductor.transaction(() => conductor.getSection("cart").set({ items: 2 }), "add item")
  );
  expect(container).toHaveTextContent('{"items":2}');
  expect(container).toHaveTextContent("add item");
});
