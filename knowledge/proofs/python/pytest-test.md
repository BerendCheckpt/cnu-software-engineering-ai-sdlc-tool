---
id: pytest-test
kind: template
language: python
title: pytest test module, arrange act assert, typed for mypy --strict
tags: [pytest, test, template]
---
```python
from shop.application import PlaceOrder
from shop.domain import Order
from tests.fakes import InMemoryOrderRepository


def test_place_order_adds_the_order_to_the_repository() -> None:
    # Arrange
    orders = InMemoryOrderRepository()
    order = Order(id="o-1", total=10)

    # Act
    PlaceOrder(orders).execute(order)

    # Assert
    assert orders.find("o-1") == order
```
