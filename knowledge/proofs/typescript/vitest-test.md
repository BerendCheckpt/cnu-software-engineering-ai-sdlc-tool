---
id: vitest-test
kind: template
language: typescript
title: Vitest test file, arrange act assert, one behaviour per test
tags: [vitest, test, template]
---
```ts
import { describe, expect, it } from "vitest";
import { PlaceOrder } from "../src/application/PlaceOrder.js";
import { InMemoryOrderRepository } from "./InMemoryOrderRepository.js";

describe("PlaceOrder", () => {
  it("adds the order to the repository", async () => {
    // Arrange
    const orders = new InMemoryOrderRepository();
    const order = { id: "o-1", total: 10 };

    // Act
    await new PlaceOrder(orders).execute(order);

    // Assert
    expect(await orders.find("o-1")).toEqual(order);
  });
});
```
