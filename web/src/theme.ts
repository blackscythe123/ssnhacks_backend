import { createTheme, type CSSVariablesResolver, type MantineColorsTuple } from '@mantine/core'

// Black, white and grey. Only status colours (done, waiting, problem) carry a hue.
// Shade 7 is the light theme's button, shade 4 the dark theme's, so this one does not run light to dark.
const ink: MantineColorsTuple = ['#f5f5f5', '#ebebeb', '#e0e0e0', '#d4d4d4', '#ededed', '#737373', '#404040', '#1f1f1f', '#171717', '#0a0a0a']
const mint: MantineColorsTuple = ['#e6f9f3', '#c5f1e3', '#9ae6cf', '#66d6b5', '#35bf99', '#1ba88c', '#128a72', '#0c6c59', '#0a5446', '#073b31']
const gold: MantineColorsTuple = ['#fdf5e3', '#f9e7c0', '#f2d391', '#ebc068', '#e6b35b', '#d09a3a', '#ae7b22', '#805710', '#66450e', '#463008']
const coral: MantineColorsTuple = ['#ffece9', '#ffd2cb', '#ffada2', '#ff8f80', '#ff7a69', '#ee5a47', '#cf4230', '#aa3223', '#84271b', '#5c1a12']
const dark: MantineColorsTuple = ['#f5f5f5', '#d4d4d4', '#a3a3a3', '#8a8a8a', '#3a3a3a', '#2a2a2a', '#141414', '#000000', '#000000', '#000000']

export const theme = createTheme({
  colors: { ink, mint, gold, coral, dark },
  primaryColor: 'ink',
  primaryShade: { light: 7, dark: 4 },
  autoContrast: true,
  respectReducedMotion: true,
  cursorType: 'pointer',
  defaultRadius: 'sm',
  fontFamily: "'Space Grotesk', system-ui, sans-serif",
  headings: { fontFamily: "'Space Grotesk', system-ui, sans-serif", fontWeight: '600' },
  components: {
    // Optional fields say so in their label, so required ones need no star.
    InputWrapper: { defaultProps: { withAsterisk: false, inputWrapperOrder: ['label', 'input', 'description', 'error'] } },
    TextInput: { defaultProps: { size: 'md' } }, PasswordInput: { defaultProps: { size: 'md' } },
    NativeSelect: { defaultProps: { size: 'md' } }, Textarea: { defaultProps: { size: 'md', autosize: true, minRows: 3 } },
    Anchor: { defaultProps: { underline: 'always' } },
    Button: { defaultProps: { size: 'md' } }, Badge: { defaultProps: { variant: 'light', tt: 'none', fw: 500, size: 'lg', radius: 'sm' } },
  },
})

/** Tinted backgrounds for badges, notes and the open page. Mantine's dark ones are close to black. */
const darkTints = Object.fromEntries(Object.entries({ ink: ['255, 255, 255', dark[0]], mint: ['53, 191, 153', mint[2]], gold: ['230, 179, 91', gold[2]], coral: ['255, 122, 105', coral[2]], gray: ['255, 255, 255', dark[1]] })
  .flatMap(([name, [rgb, text]]) => [[`--mantine-color-${name}-light`, `rgba(${rgb}, 0.17)`], [`--mantine-color-${name}-light-hover`, `rgba(${rgb}, 0.24)`], [`--mantine-color-${name}-light-color`, text!]]))

export const cssVariables: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-body': '#f7f7f7', '--mantine-color-text': '#171717', '--mantine-color-dimmed': '#595959', '--mantine-color-placeholder': '#6b6b6b',
    '--panel': '#ffffff', '--edge': '#dedede', '--soft': '#f0f0f0', '--accent': '#1f1f1f',
  },
  dark: {
    ...darkTints,
    '--mantine-color-dimmed': '#a3a3a3', '--mantine-color-placeholder': '#8f8f8f',
    '--panel': '#0c0c0c', '--edge': '#2a2a2a', '--soft': '#1c1c1c', '--accent': '#ededed',
  },
})
