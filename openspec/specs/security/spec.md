# security Specification

## Purpose
TBD - created by archiving change establish-baseline. Update Purpose after archive.
## Requirements
### Requirement: Album Token Validation
The system SHALL validate album tokens to prevent unauthorized access and information disclosure.

#### Scenario: Valid 15-character alphanumeric token accepted
- **WHEN** a token matching `/^[A-Za-z0-9]{15}$/` is provided
- **THEN** the request proceeds to album handling

#### Scenario: Invalid token format returns 404
- **WHEN** a token does not match the expected format
- **THEN** HTTP 404 is returned without revealing why
- **AND** no system details are exposed

### Requirement: Rate Limiting
The system SHALL limit request rates to prevent abuse.

#### Scenario: Rate limit applied per IP
- **WHEN** more than `RATE_LIMIT_MAX` requests (default 100) are made from same IP
- **THEN** subsequent requests within `RATE_LIMIT_WINDOW_MS` (default 5 minutes) are rejected
- **AND** HTTP 429 is returned

### Requirement: Security Headers
The system SHALL set appropriate security headers on all responses.

#### Scenario: Express version hidden
- **WHEN** any response is sent
- **THEN** X-Powered-By header is not present

#### Scenario: Helmet.js headers applied
- **WHEN** any response is sent
- **THEN** standard security headers from helmet.js are included

### Requirement: Input Validation
The system SHALL validate all user inputs.

#### Scenario: Slideshow parameters validated
- **WHEN** URL parameters like interval are provided
- **THEN** they are parsed and clamped to valid ranges

#### Scenario: Image filename validated
- **WHEN** image filename is requested
- **THEN** it must match `/^[a-f0-9]{64}\.jpg$/`
- **AND** invalid formats return HTTP 400

### Requirement: Error Message Sanitization
The system SHALL not expose internal system details in error responses.

#### Scenario: Generic error messages for failures
- **WHEN** an internal error occurs
- **THEN** response contains generic message like "Service temporarily unavailable"
- **AND** detailed error is logged server-side only

### Requirement: Optional Basic Authentication
The system SHALL support optional HTTP Basic Authentication.

#### Scenario: Basic auth enforced when enabled
- **WHEN** `REQUIRE_BASIC_AUTH=true` is set
- **THEN** requests without valid credentials are rejected with 401

### Requirement: IP Allowlist
The system SHALL support optional IP-based access control.

#### Scenario: Only allowed IPs can access when configured
- **WHEN** `ALLOWED_IPS` environment variable is set
- **THEN** requests from non-listed IPs are rejected

