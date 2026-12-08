const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const androidDir = path.resolve(__dirname, "..", "android");
if (!fs.existsSync(androidDir)) {
    console.error(
        `Android native project directory not found at ${androidDir}. Run "npm run prebuild" first.`,
    );
    process.exit(1);
}
const gradleExecutable =
    process.platform === "win32" ? "gradlew.bat" : "./gradlew";
const result = spawnSync(gradleExecutable, process.argv.slice(2), {
    cwd: androidDir,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
        ...process.env,
        NODE_ENV: process.env.NODE_ENV || "development",
    },
});

if (result.error) {
    console.error(result.error.message);
    process.exit(1);
}

process.exit(result.status ?? 1);
