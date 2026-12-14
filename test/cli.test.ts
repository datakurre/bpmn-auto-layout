import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli, isCliEntrypoint, HELP_TEXT, VERSION, type CliIo } from '../src/cli';

const sampleBpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" />
  </bpmn:process>
</bpmn:definitions>`;

describe('cli', () => {
  it('prints help when no arguments provided', async () => {
    let stdoutOutput = '';
    const io: CliIo = {
      stdout: (msg) => {
        stdoutOutput += msg;
      },
      stderr: () => {},
      readFile: () => '',
      writeFile: () => {},
    };

    const code = await runCli([], io);
    expect(code).toBe(0);
    expect(stdoutOutput).toBe(HELP_TEXT);
  });

  it('prints help when -h or --help is passed', async () => {
    let stdoutOutput = '';
    const io: CliIo = {
      stdout: (msg) => {
        stdoutOutput += msg;
      },
      stderr: () => {},
      readFile: () => '',
      writeFile: () => {},
    };

    const code1 = await runCli(['-h'], io);
    expect(code1).toBe(0);
    expect(stdoutOutput).toBe(HELP_TEXT);

    stdoutOutput = '';
    const code2 = await runCli(['--help'], io);
    expect(code2).toBe(0);
    expect(stdoutOutput).toBe(HELP_TEXT);
  });

  it('outputs layouted BPMN to stdout when no output file is provided', async () => {
    let stdoutOutput = '';
    const io: CliIo = {
      stdout: (msg) => {
        stdoutOutput += msg;
      },
      stderr: () => {},
      readFile: () => sampleBpmn,
      writeFile: () => {},
    };

    const code = await runCli(['input.bpmn'], io);
    expect(code).toBe(0);
    expect(stdoutOutput).toContain('Process_1');
  });

  it('outputs layouted BPMN to stdout when output is "-"', async () => {
    let stdoutOutput = '';
    const io: CliIo = {
      stdout: (msg) => {
        stdoutOutput += msg;
      },
      stderr: () => {},
      readFile: () => sampleBpmn,
      writeFile: () => {},
    };

    const code = await runCli(['input.bpmn', '-'], io);
    expect(code).toBe(0);
    expect(stdoutOutput).toContain('Process_1');
  });

  it('writes layouted BPMN to output file when path provided', async () => {
    let writtenFile = '';
    let writtenContent = '';
    const io: CliIo = {
      stdout: () => {},
      stderr: () => {},
      readFile: () => sampleBpmn,
      writeFile: (file, content) => {
        writtenFile = file;
        writtenContent = content;
      },
    };

    const code = await runCli(['input.bpmn', 'output.bpmn'], io);
    expect(code).toBe(0);
    expect(writtenFile).toBe('output.bpmn');
    expect(writtenContent).toContain('Process_1');
  });

  it('handles Error instances and writes to stderr', async () => {
    let stderrOutput = '';
    const io: CliIo = {
      stdout: () => {},
      stderr: (msg) => {
        stderrOutput += msg;
      },
      readFile: () => {
        throw new Error('File not found');
      },
      writeFile: () => {},
    };

    const code = await runCli(['missing.bpmn'], io);
    expect(code).toBe(1);
    expect(stderrOutput).toContain('Error: File not found');
  });

  it('handles non-Error thrown values and writes to stderr', async () => {
    let stderrOutput = '';
    const io: CliIo = {
      stdout: () => {},
      stderr: (msg) => {
        stderrOutput += msg;
      },
      readFile: () => {
        throw 'Unexpected string error';
      },
      writeFile: () => {},
    };

    const code = await runCli(['bad.bpmn'], io);
    expect(code).toBe(1);
    expect(stderrOutput).toContain('Error: Unexpected string error');
  });

  it('uses defaultIo correctly when called without custom io', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const tempDir = mkdtempSync(join(tmpdir(), 'bpmn-cli-default-io-'));
    const tempIn = join(tempDir, 'input.bpmn');
    const tempOut = join(tempDir, 'output.bpmn');

    try {
      // Test default stdout
      const codeHelp = await runCli(['--help']);
      expect(codeHelp).toBe(0);
      expect(stdoutSpy).toHaveBeenCalledWith(HELP_TEXT);

      // Test default readFile and writeFile
      writeFileSync(tempIn, sampleBpmn, 'utf-8');
      const codeFile = await runCli([tempIn, tempOut]);
      expect(codeFile).toBe(0);
      expect(existsSync(tempOut)).toBe(true);

      // Test default stderr
      const codeError = await runCli([join(tempDir, 'nonexistent-file.bpmn')]);
      expect(codeError).toBe(1);
      expect(stderrSpy).toHaveBeenCalled();
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prints version when -v or --version is passed', async () => {
    let stdoutOutput = '';
    const io: CliIo = {
      stdout: (msg) => {
        stdoutOutput += msg;
      },
      stderr: () => {},
      readFile: () => '',
      writeFile: () => {},
    };

    const code1 = await runCli(['-v'], io);
    expect(code1).toBe(0);
    expect(stdoutOutput).toBe('0.1.0\n');

    stdoutOutput = '';
    const code2 = await runCli(['--version'], io);
    expect(code2).toBe(0);
    expect(stdoutOutput).toBe('0.1.0\n');
  });

  it('supports in-place layout via -i and --in-place', async () => {
    let writtenFile = '';
    let writtenContent = '';
    const io: CliIo = {
      stdout: () => {},
      stderr: () => {},
      readFile: () => sampleBpmn,
      writeFile: (file, content) => {
        writtenFile = file;
        writtenContent = content;
      },
    };

    const code1 = await runCli(['-i', 'process.bpmn'], io);
    expect(code1).toBe(0);
    expect(writtenFile).toBe('process.bpmn');
    expect(writtenContent).toContain('Process_1');

    writtenFile = '';
    writtenContent = '';
    const code2 = await runCli(['--in-place', 'process.bpmn'], io);
    expect(code2).toBe(0);
    expect(writtenFile).toBe('process.bpmn');
    expect(writtenContent).toContain('Process_1');
  });

  it('supports custom grid spacing via -s and --spacing', async () => {
    let writtenContent = '';
    const io: CliIo = {
      stdout: () => {},
      stderr: () => {},
      readFile: () => sampleBpmn,
      writeFile: (_, content) => {
        writtenContent = content;
      },
    };

    const code1 = await runCli(['-s', '80', 'in.bpmn', 'out.bpmn'], io);
    expect(code1).toBe(0);
    expect(writtenContent).toContain('Process_1');

    const code2 = await runCli(['--spacing', '100', 'in.bpmn', 'out.bpmn'], io);
    expect(code2).toBe(0);
    expect(writtenContent).toContain('Process_1');

    const codeDangling = await runCli(['in.bpmn', '-s'], io);
    expect(codeDangling).toBe(0);
  });

  it('keeps activities at 100x80 by default and stretches them with --fit-activity-labels', async () => {
    const twoTasks = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_Short" name="Short" />
    <bpmn:task id="Task_Long" name="Record permission-to-print decision and opponent appointments" />
    <bpmn:sequenceFlow id="Flow_1" sourceRef="Task_Short" targetRef="Task_Long" />
  </bpmn:process>
</bpmn:definitions>`;
    const taskBounds = async (
      args: string[]
    ): Promise<Record<'Task_Short' | 'Task_Long', { width: number; height: number }>> => {
      let written = '';
      const io: CliIo = {
        stdout: () => {},
        stderr: () => {},
        readFile: () => twoTasks,
        writeFile: (_, content) => {
          written = content;
        },
      };
      expect(await runCli([...args, 'in.bpmn', 'out.bpmn'], io)).toBe(0);
      const readSize = (id: string) => {
        const match = written.match(
          new RegExp(`bpmnElement="${id}">\\s*<dc:Bounds[^>]*width="(\\d+)"\\s+height="(\\d+)"`)
        );
        return { width: Number(match![1]), height: Number(match![2]) };
      };
      return { Task_Short: readSize('Task_Short'), Task_Long: readSize('Task_Long') };
    };

    expect(await taskBounds([])).toEqual({
      Task_Short: { width: 100, height: 80 },
      Task_Long: { width: 100, height: 80 },
    });
    expect(await taskBounds(['--no-normalize-sizes'])).toEqual({
      Task_Short: { width: 100, height: 80 },
      Task_Long: { width: 100, height: 80 },
    });

    const uniformStretched = await taskBounds(['--fit-activity-labels']);
    expect(uniformStretched.Task_Short.width).toBeGreaterThan(100);
    expect(uniformStretched.Task_Long.width).toBeGreaterThan(100);
    expect(uniformStretched.Task_Short).toEqual(uniformStretched.Task_Long);

    const perLabelStretched = await taskBounds(['--fit-activity-labels', '--no-normalize-sizes']);
    expect(perLabelStretched.Task_Short).toEqual({ width: 100, height: 80 });
    expect(perLabelStretched.Task_Long.width).toBeGreaterThan(100);
  });

  describe('isCliEntrypoint', () => {
    it('matches direct paths and symlinks, and rejects non-matching, missing, or undefined paths', () => {
      const tempDir = mkdtempSync(join(tmpdir(), 'bpmn-cli-entrypoint-'));
      try {
        const entryFile = join(tempDir, 'cli.js');
        const otherFile = join(tempDir, 'other.js');
        const symlinkPath = join(tempDir, 'bpmn-auto-layout');
        writeFileSync(entryFile, '', 'utf-8');
        writeFileSync(otherFile, '', 'utf-8');
        symlinkSync(entryFile, symlinkPath);

        const moduleUrl = pathToFileURL(entryFile).href;

        expect(isCliEntrypoint(entryFile, moduleUrl)).toBe(true);
        expect(isCliEntrypoint(symlinkPath, moduleUrl)).toBe(true);
        expect(isCliEntrypoint(otherFile, moduleUrl)).toBe(false);
        expect(isCliEntrypoint(join(tempDir, 'missing.js'), moduleUrl)).toBe(false);
        expect(isCliEntrypoint(undefined, moduleUrl)).toBe(false);
        expect(isCliEntrypoint(entryFile, 'not-a-valid-file-url')).toBe(false);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  it('executes built CLI when invoked through a symlinked bin name', () => {
    const cliDistPath = resolve('dist/cli.js');
    if (!existsSync(cliDistPath)) {
      execFileSync(process.execPath, [resolve('esbuild.config.mjs')]);
    }

    const tempDir = mkdtempSync(join(tmpdir(), 'bpmn-cli-symlink-'));
    try {
      const symlinkPath = join(tempDir, 'bpmn-auto-layout');
      const inputPath = join(tempDir, 'input.bpmn');
      symlinkSync(cliDistPath, symlinkPath);
      writeFileSync(inputPath, sampleBpmn, 'utf-8');

      const versionOutput = execFileSync(process.execPath, [symlinkPath, '--version'], {
        encoding: 'utf-8',
      });
      expect(versionOutput).toBe(`${VERSION}\n`);

      const layoutOutput = execFileSync(process.execPath, [symlinkPath, inputPath], {
        encoding: 'utf-8',
      });
      expect(layoutOutput).toContain('bpmndi:BPMNDiagram');
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
