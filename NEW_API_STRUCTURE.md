# API Structure Documentation

The API has been fully restructured with separate controllers and routes for Admin (Web) and Employee (Mobile) applications.

## New Route Structure

### Admin Routes (Web Application)

**Base URL:** `/api/v1/admin`

| Method | Endpoint                      | Description                              | Access                      |
| ------ | ----------------------------- | ---------------------------------------- | --------------------------- |
| POST   | `/api/v1/admin/register`      | Register new admin & create organization | Public                      |
| POST   | `/api/v1/admin/login`         | Admin login                              | Public                      |
| POST   | `/api/v1/admin/logout`        | Admin logout                             | Authenticated               |
| GET    | `/api/v1/admin/refresh-token` | Refresh admin access token               | Public (with refresh token) |
| GET    | `/api/v1/admin/initialize`    | Initialize admin session                 | Authenticated               |

### Employee Routes (Mobile Application)

**Base URL:** `/api/v1/employee`

| Method | Endpoint                         | Description                   | Access                      |
| ------ | -------------------------------- | ----------------------------- | --------------------------- |
| POST   | `/api/v1/employee/register`      | Register employee with org ID | Public                      |
| POST   | `/api/v1/employee/login`         | Employee login                | Public                      |
| POST   | `/api/v1/employee/logout`        | Employee logout               | Authenticated               |
| GET    | `/api/v1/employee/refresh-token` | Refresh employee access token | Public (with refresh token) |
| GET    | `/api/v1/employee/initialize`    | Initialize employee session   | Authenticated               |

## File Structure

```
backend/src/
├── controllers/
│   ├── admin.controller.js      # Admin-specific controllers
│   ├── employee.controller.js   # Employee-specific controllers
│   ├── task.controller.js       # Task controllers (to be updated)
│   └── user.controller.js       # (Can be removed/deprecated)
├── routes/
│   ├── admin.route.js           # Admin routes
│   ├── employee.route.js        # Employee routes
│   ├── task.route.js            # Task routes (to be updated)
│   └── user.route.js            # (Can be removed/deprecated)
├── models/
│   ├── user.model.js
│   ├── organization.model.js
│   └── task.model.js
└── app.js                       # Updated with new routes
```

## Admin API Examples

### 1. Register Admin

**POST** `/api/v1/admin/register`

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

**Response:**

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

**POST** `/api/v1/admin/login`

```json
{
  "email": "nabs@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response:**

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

## Employee API Examples

### 1. Register Employee

**POST** `/api/v1/employee/register`

```json
{
  "uniqueOrganizationId": "BLINKS-123456",
  "name": "Jane Smith",
  "email": "jane@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response:**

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

**POST** `/api/v1/employee/login`

```json
{
  "email": "jane@blinks.com",
  "password": "P@ssw0rd"
}
```

**Response:**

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

## JWT Token Payload

Both admin and employee tokens include:

```json
{
  "_id": "user_id",
  "email": "user@example.com",
  "userType": "admin" | "employee",
  "organizationId": "org_id"
}
```

This allows middleware to:

- ✅ Identify user type (admin vs employee)
- ✅ Check organization membership
- ✅ Filter tasks based on user role

## Task Filtering Logic (To Implement)

### Admin Task Access

```javascript
// Admin sees ALL tasks they created in their organization
const tasks = await Task.find({
  createdBy: adminUserId,
  organizationId: adminOrgId,
});
```

### Employee Task Access

```javascript
// Employee sees only tasks assigned to them
const tasks = await Task.find({
  organizationId: employeeOrgId,
  $or: [{ assignedTo: employeeUserId }, { createdBy: employeeUserId }],
});
```

## Authentication Middleware

You should create middleware to verify tokens and extract user info:

```javascript
// middleware/auth.middleware.js
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../config/constant.js";

export const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Access token required" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // Contains: _id, email, userType, organizationId
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};

export const verifyAdmin = (req, res, next) => {
  if (req.user.userType !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
};

export const verifyEmployee = (req, res, next) => {
  if (req.user.userType !== "employee") {
    return res.status(403).json({ message: "Employee access required" });
  }
  next();
};
```

## Migration from Old Structure

### Deprecated Endpoints ❌

- `/api/v1/users/register`
- `/api/v1/users/login`
- `/api/v1/users/logout`
- `/api/v1/users/refresh-token`
- `/api/v1/users/initialize`
- `/api/v1/users/admin/*`
- `/api/v1/users/employee/*`

### New Endpoints ✅

- `/api/v1/admin/*` - All admin operations
- `/api/v1/employee/*` - All employee operations

## Benefits of New Structure

✅ **Clear Separation** - Admin and employee logic completely separated  
✅ **Better Security** - Role-based access control at route level  
✅ **Scalability** - Easy to add platform-specific features  
✅ **Maintainability** - Smaller, focused controller files  
✅ **Task Filtering** - Access token contains userType for filtering  
✅ **Clean URLs** - `/api/v1/admin/*` vs `/api/v1/employee/*`

## Next Steps

1. ✅ Create separate admin and employee controllers
2. ✅ Create separate admin and employee routes
3. ✅ Update app.js with new route structure
4. 🔄 Create authentication middleware
5. 🔄 Update task routes for admin/employee separation
6. 🔄 Implement task filtering based on userType
7. 🔄 Remove/deprecate old user.route.js and user.controller.js
