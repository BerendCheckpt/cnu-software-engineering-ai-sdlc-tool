---
id: xunit-test
kind: template
language: dotnet
title: xUnit test class, arrange act assert, one behaviour per test
tags: [xunit, test, template, csharp]
---
```csharp
namespace Shop.Tests;

public sealed class PlaceOrderTests
{
    [Fact]
    public async Task AddsTheOrderToTheRepository()
    {
        // Arrange
        var orders = new InMemoryOrderRepository();
        var placeOrder = new PlaceOrder(orders);
        var order = Order.Create(new OrderId(Guid.NewGuid()));

        // Act
        await placeOrder.ExecuteAsync(order, TestContext.Current.CancellationToken);

        // Assert
        Assert.Same(order, await orders.FindAsync(order.Id, TestContext.Current.CancellationToken));
    }
}
```
