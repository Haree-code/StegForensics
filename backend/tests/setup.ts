process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/stegoforensics_test';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-must-be-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-must-be-at-least-32-characters-long';
process.env.BCRYPT_COST ??= '10';
