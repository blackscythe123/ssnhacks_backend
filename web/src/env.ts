export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000'
/** Local development signs in with a role picker; production uses Cognito email codes. */
export const DEV_LOGIN = (import.meta.env.VITE_DEV_LOGIN as string | undefined) === '1' || !import.meta.env.VITE_COGNITO_CLIENT_ID
export const COGNITO = {
  region: (import.meta.env.VITE_COGNITO_REGION as string | undefined) ?? 'ap-south-1',
  clientId: (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined) ?? '',
}
