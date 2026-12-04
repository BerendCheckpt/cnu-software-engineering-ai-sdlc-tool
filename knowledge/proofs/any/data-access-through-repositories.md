---
id: data-access-through-repositories
kind: steps
language: any
title: Data access goes through a repository; services hold no SQL
tags: [repository, data-access, architecture, solid]
always: true
---
1. Put every query and every write behind a repository interface (port) named for the aggregate, for example
   `IOrderRepository`.
2. Implement it in the infrastructure layer; only that class knows the database, the ORM or the SQL.
3. Services and use cases depend on the interface, receive it through the constructor, and never build SQL or open a
   connection themselves.
4. Test services with an in-memory or fake repository; test the repository against a real database.
