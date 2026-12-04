---
id: repository-pg
kind: snippet
language: typescript
title: Repository over node-postgres, the service depends on the interface
tags: [repository, postgres, data-access]
---
```ts
export interface IOrderRepository {
  find(id: string): Promise<Order | undefined>;
  add(order: Order): Promise<void>;
}

export class PostgresOrderRepository implements IOrderRepository {
  constructor(private readonly pool: pg.Pool) {}

  async find(id: string): Promise<Order | undefined> {
    const { rows } = await this.pool.query<OrderRow>("SELECT * FROM orders WHERE id = $1", [id]);
    return rows[0] ? toOrder(rows[0]) : undefined;
  }

  async add(order: Order): Promise<void> {
    await this.pool.query("INSERT INTO orders (id, total) VALUES ($1, $2)", [order.id, order.total]);
  }
}

export class PlaceOrder {
  constructor(private readonly orders: IOrderRepository) {}

  execute(order: Order): Promise<void> {
    return this.orders.add(order);
  }
}
```
