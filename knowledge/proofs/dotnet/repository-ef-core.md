---
id: repository-ef-core
kind: snippet
language: dotnet
title: Repository over EF Core, the service depends on the interface
tags: [repository, efcore, data-access, csharp]
---
```csharp
public interface IOrderRepository
{
    Task<Order?> FindAsync(OrderId id, CancellationToken cancellationToken);
    Task AddAsync(Order order, CancellationToken cancellationToken);
}

public sealed class OrderRepository(ShopDbContext db) : IOrderRepository
{
    public Task<Order?> FindAsync(OrderId id, CancellationToken cancellationToken) =>
        db.Orders.SingleOrDefaultAsync(o => o.Id == id, cancellationToken);

    public async Task AddAsync(Order order, CancellationToken cancellationToken)
    {
        await db.Orders.AddAsync(order, cancellationToken).ConfigureAwait(false);
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
    }
}

public sealed class PlaceOrder(IOrderRepository orders)
{
    public Task ExecuteAsync(Order order, CancellationToken cancellationToken) =>
        orders.AddAsync(order, cancellationToken);
}
```
