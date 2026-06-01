# Separated API Endpoints Documentation

The user API has been split into separate endpoints for **Admin (Web Application)** and **Employee (Mobile Application)**.

## Admin Endpoints (Web Application)

Base Path: `/api/users/admin`

### 1. Register Admin

**POST** `/api/users/admin/register`

Creates a new admin user and organization.

**Request Body:**

```json
{
  "organizationName": "Blinks Labs Pvt Ltd",
  "name": "Nabs Sarkar",
  "email": "nabs@blinks.com",
  "password": "P@ssw0rd",
  "phoneNumber": "+1234567890",
  "organizationSize": "Medium-Team"
}
```

**Response (201):**

```json
{
  "message": "Admin registered successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a1",
    "name": "Nabs Sarkar",
    "email": "nabs@blinks.com",
    "userType": "admin",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

### 2. Login Admin

**POST** `/api/users/admin/login`

**Request Body:**

```json
{
  "email": "nabs@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response (200):**

```json
{
  "message": "Admin logged in successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a1",
    "name": "Nabs Sarkar",
    "email": "nabs@blinks.com",
    "userType": "admin",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

### 3. Logout Admin

**POST** `/api/users/admin/logout`

**Request Body:**

```json
{
  "email": "nabs@blinks.com"
}
```

**Response (200):**

```json
{
  "message": "Admin logged out successfully"
}
```

### 4. Refresh Admin Token

**GET** `/api/users/admin/refresh-token`

**Headers:**

```
Authorization: Bearer <refresh_token>
```

**Response (200):**

```json
{
  "message": "Access token refreshed successfully",
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a1",
    "name": "Nabs Sarkar",
    "email": "nabs@blinks.com",
    "userType": "admin",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456"
  }
}
```

### 5. Admin Initialize

**GET** `/api/users/admin/initialize`

**Headers:**

```
Authorization: Bearer <access_token>
```

**Response (200):**

```json
{
  "message": "Admin initialized successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a1",
    "name": "Nabs Sarkar",
    "email": "nabs@blinks.com",
    "userType": "admin",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

---

## Employee Endpoints (Mobile Application)

Base Path: `/api/users/employee`

### 1. Register Employee

**POST** `/api/users/employee/register`

Joins an existing organization using the unique organization ID.

**Request Body:**

```json
{
  "uniqueOrganizationId": "BLINKS-123456",
  "name": "Jane Smith",
  "email": "jane@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response (201):**

```json
{
  "message": "Employee registered successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a3",
    "name": "Jane Smith",
    "email": "jane@blinks.com",
    "userType": "employee",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

### 2. Login Employee

**POST** `/api/users/employee/login`

**Request Body:**

```json
{
  "email": "jane@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response (200):**

```json
{
  "message": "Employee logged in successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a3",
    "name": "Jane Smith",
    "email": "jane@blinks.com",
    "userType": "employee",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

### 3. Logout Employee

**POST** `/api/users/employee/logout`

**Request Body:**

```json
{
  "email": "jane@blinks.com"
}
```

**Response (200):**

```json
{
  "message": "Employee logged out successfully"
}
```

### 4. Refresh Employee Token

**GET** `/api/users/employee/refresh-token`

**Headers:**

```
Authorization: Bearer <refresh_token>
```

**Response (200):**

```json
{
  "message": "Access token refreshed successfully",
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a3",
    "name": "Jane Smith",
    "email": "jane@blinks.com",
    "userType": "employee",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456"
  }
}
```

### 5. Employee Initialize

**GET** `/api/users/employee/initialize`

**Headers:**

```
Authorization: Bearer <access_token>
```

**Response (200):**

```json
{
  "message": "Employee initialized successfully",
  "user": {
    "id": "60d5ec49f1b2c8b1f8e4e1a3",
    "name": "Jane Smith",
    "email": "jane@blinks.com",
    "userType": "employee",
    "organizationId": "60d5ec49f1b2c8b1f8e4e1a2",
    "organizationName": "Blinks Labs Pvt Ltd",
    "uniqueOrganizationId": "BLINKS-123456",
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
}
```

---

## Key Differences

### Admin Flow:

1. Register with organization details → Creates organization + admin user
2. Receives unique organization ID to share with employees
3. Manages tasks via web application

### Employee Flow:

1. Register with unique organization ID → Joins existing organization
2. Gets organization details upon registration
3. Manages tasks via mobile application

## Error Responses

Both admin and employee endpoints return similar error responses:

### 400 - Bad Request

```json
{
  "message": "User already exists"
}
```

### 401 - Unauthorized

```json
{
  "message": "Invalid email or password"
}
```

### 404 - Not Found

```json
{
  "message": "Organization not found"
}
```

### 500 - Server Error

```json
{
  "message": "Server error"
}
```

## Migration Notes

**Old Endpoints (Deprecated):**

- ❌ `POST /api/users/register`
- ❌ `POST /api/users/login`
- ❌ `POST /api/users/logout`
- ❌ `GET /api/users/refresh-token`
- ❌ `GET /api/users/initialize`

**New Endpoints:**

- ✅ `POST /api/users/admin/*` - For web application
- ✅ `POST /api/users/employee/*` - For mobile application

This separation allows:

- ✅ Better security with role-specific endpoints
- ✅ Different authentication flows for web vs mobile
- ✅ Clearer API structure and documentation
- ✅ Easier to add platform-specific features
