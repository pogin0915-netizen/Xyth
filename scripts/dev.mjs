// Builds once, then starts the app. Run again after changing source files.
import { spawn } from 'node:child_process';
import electron from 'electron';
import './build.mjs';

spawn(electron, ['.'], { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
