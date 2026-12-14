# bpmn-auto-layout

Auto-layout BPMN 2.0 diagrams, generating missing DI (Diagram Interchange) information.

## Installation

Install directly from [GitHub Releases](https://github.com/datakurre/bpmn-auto-layout/releases) (no npmjs.org registry required):

```bash
# Pinned release
npm install https://github.com/datakurre/bpmn-auto-layout/releases/download/v0.1.0/bpmn-auto-layout-0.1.0.tgz

# Latest release
npm install https://github.com/datakurre/bpmn-auto-layout/releases/latest/download/bpmn-auto-layout.tgz
```

## Usage

```typescript
import { layoutProcess } from 'bpmn-auto-layout';

const layoutedXml = await layoutProcess(rawBpmnXml);
```

### CLI

```bash
npx bpmn-auto-layout input.bpmn [output.bpmn]
```

## Development

Use the Nix development shell:

```bash
nix develop --command <command>
```

Available scripts:

```bash
npm run build        # Build bundle (ESM/CJS) and type declarations (.d.ts)
npm run typecheck    # Run TypeScript type check
npm test             # Run test suite with Vitest
npm run lint         # Run ESLint
npm run format       # Format code with Prettier
```

## License

MIT
