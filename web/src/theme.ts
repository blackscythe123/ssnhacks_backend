import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core'

// The main site's colours, widened to ten shades so both themes stay readable.
const lavender: MantineColorsTuple = ['#f4f0fc', '#e6defa', '#d3c4f5', '#bda8ee', '#a58ae2', '#9173d6', '#7d5cc6', '#6847ad', '#543890', '#3f2a6e']
const mint: MantineColorsTuple = ['#e6f9f3', '#c5f1e3', '#9ae6cf', '#66d6b5', '#35bf99', '#1ba88c', '#128a72', '#0c6c59', '#0a5446', '#073b31']
const gold: MantineColorsTuple = ['#fdf5e3', '#f9e7c0', '#f2d391', '#ebc068', '#e6b35b', '#d09a3a', '#ae7b22', '#805710', '#66450e', '#463008']
const coral: MantineColorsTuple = ['#ffece9', '#ffd2cb', '#ffada2', '#ff8f80', '#ff7a69', '#ee5a47', '#cf4230', '#aa3223', '#84271b', '#5c1a12']
const dark: MantineColorsTuple = ['#f0edfa', '#cfc9e0', '#b3acc9', '#8a82a6', '#3f375c', '#2f2845', '#1c1730', '#141020', '#100c1a', '#0b0813']

export const theme = createTheme({
  colors: { lavender, mint, gold, coral, dark },
  primaryColor: 'lavender',
  primaryShade: { light: 7, dark: 4 },
  autoContrast: true,
  respectReducedMotion: true,
  cursorType: 'pointer',
  defaultRadius: 'sm',
  fontFamily: "'Space Grotesk', system-ui, sans-serif",
  headings: { fontFamily: "'Syne', system-ui, sans-serif", fontWeight: '700' },
  components: {
    // Optional fields say so in their label, so required ones need no star.
    InputWrapper: { defaultProps: { withAsterisk: false, inputWrapperOrder: ['label', 'input', 'description', 'error'] } },
    TextInput: { defaultProps: { size: 'md' } }, PasswordInput: { defaultProps: { size: 'md' } },
    NativeSelect: { defaultProps: { size: 'md' } }, Textarea: { defaultProps: { size: 'md', autosize: true, minRows: 3 } },
    Button: { defaultProps: { size: 'md' } }, Badge: { defaultProps: { variant: 'light', tt: 'none', fw: 500, size: 'lg', radius: 'sm' } },
  },
})

/** Tinted backgrounds for badges, notes and the open page. Mantine's dark ones are close to black. */
const darkTints = Object.fromEntries(Object.entries({ lavender: ['165, 138, 226', lavender[2]], mint: ['53, 191, 153', mint[2]], gold: ['230, 179, 91', gold[2]], coral: ['255, 122, 105', coral[2]], gray: ['179, 172, 201', dark[1]] })
  .flatMap(([name, [rgb, text]]) => [[`--mantine-color-${name}-light`, `rgba(${rgb}, 0.17)`], [`--mantine-color-${name}-light-hover`, `rgba(${rgb}, 0.24)`], [`--mantine-color-${name}-light-color`, text!]]))

export const cssVariables: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-body': '#f5f2fb', '--mantine-color-text': '#1d1730', '--mantine-color-dimmed': '#5b5372', '--mantine-color-placeholder': '#6d6584',
    '--panel': '#ffffff', '--edge': '#dcd5ea', '--soft': '#efeaf9', '--accent': '#6847ad',
  },
  dark: {
    ...darkTints,
    '--mantine-color-dimmed': '#b3acc9', '--mantine-color-placeholder': '#968eb0',
    '--panel': '#1c1730', '--edge': '#352d4e', '--soft': '#261f3e', '--accent': '#bda8ee',
  },
})
