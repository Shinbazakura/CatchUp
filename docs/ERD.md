```mermaid
erDiagram
    User ||--o{ Wallet : "owns"
    User ||--o{ Transaction : "owns"
    User ||--o{ PhotoBacklog : "owns"
    Wallet ||--o{ Transaction : "contains"
    Transaction ||--o| PhotoBacklog : "confirmed from"

    User {
        string id PK
        string username UK
        string password_hash
        timestamp created_at
    }

    Wallet {
        string id PK
        string user_id FK
        string label
        timestamp created_at
    }

    Transaction {
        string id PK
        string user_id FK
        string wallet_id FK
        enum type "expense | income"
        decimal amount
        string category
        string note "nullable"
        string image_url "nullable"
        date date
        timestamp created_at
        timestamp updated_at
    }

    PhotoBacklog {
        string id PK
        string user_id FK
        string image_url
        json llm_result "nullable"
        enum status "pending | confirmed | discarded"
        string confirmed_transaction_id FK
        timestamp created_at
    }
```