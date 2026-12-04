export interface LicenseIssuerConfiguration {
  legal_name: string | null
  address: string | null
  phone: string | null
  email: string | null
  website: string | null
  registration_number: string | null
  tax_number: string | null
}

/**
 * Official TOKÉ issuer details are deployment configuration. No company identity
 * or contact information is guessed when a deployment has not configured it.
 */
export function getLicenseIssuerConfiguration(env: NodeJS.ProcessEnv = process.env): LicenseIssuerConfiguration {
  const value = (name: string) => env[name]?.trim() || null
  return {
    legal_name: value('TOKE_ISSUER_LEGAL_NAME'),
    address: value('TOKE_ISSUER_ADDRESS'),
    phone: value('TOKE_ISSUER_PHONE'),
    email: value('TOKE_ISSUER_EMAIL'),
    website: value('TOKE_ISSUER_WEBSITE'),
    registration_number: value('TOKE_ISSUER_REGISTRATION_NUMBER'),
    tax_number: value('TOKE_ISSUER_TAX_NUMBER'),
  }
}
