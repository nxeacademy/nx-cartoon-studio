# UI Tokens — sampled from the reference image

Sampled programmatically (PIL region averages / dominant-color bins) from
`NX_Cartoon_Studio_Editor.png` on 2026-12-03. These values — not guesses —
drive `tailwind.config.js` and `src/renderer/styles.css`.

| Element | Sampled hex | Notes |
|---|---|---|
| Top bar background | `#0E1232` | point sample, centre of top bar |
| App background (deep) | `#0A0D29` | window edges / deepest areas |
| App background (status bar) | `#101233` | bottom status strip |
| Panel background | `#171D42` (range `#131738`–`#1A1F46`) | media/AI/preview panel headers & gaps |
| Panel inset (inputs) | `#0D1030` | fields sit darker than panels |
| Panel raised | `#232A5E` | chips, hover states |
| Violet border tint | `#2B1986` | AI panel top edge — borders glow violet |
| Import button | `#632AF8` | solid vivid violet |
| Generate Project button | `#7328FA` → `#7020F0` dominant | vivid violet, gradient + glow |
| Active nav pill (Video Editor) | `#400CBD` point / `#5010D0` bins | saturated purple gradient pill |
| Home nav pill | `#102080`–`#0030A0` bins | blue gradient pill |
| Preview button | `#3010A0`–`#4010B0` | deep purple pill |
| Test Connection button | `#23C71B` / `#10C010` bins | vivid green |
| Connected badge | green on `#0A0D29` | dark chip, green dot/text |
| NVIDIA Ready card | `#101050` | deep indigo-blue card |
| Export Video button | `#9020F0` / `#8020F0` dominant bins | bright violet→blue gradient + glow |
| Character track | `#633DDF` | saturated violet fill |
| Text track | `#0F6167` (bins `#006060`) | teal-green fill |
| Audio track background | `#1040B0`–`#1050C0` | deep blue |
| Audio waveform | `#16B9FE` | bright cyan |
| Effects track | `#7A2C98` (bins `#702090`) | magenta→violet |
| Playhead | bright cyan-blue | line + diamond handle |
| Scrubber (preview) | violet fill | purple progress bar under preview |

Design rules derived from the samples: the app background is a subtle
vertical indigo gradient (`#12173E` → `#0A0D29`); panels are clearly lighter
indigo with 1px violet-tinted borders, 14px radius and a soft outer glow;
primary buttons are vivid gradients with coloured glow shadows — nothing in
the app is flat/muted.
