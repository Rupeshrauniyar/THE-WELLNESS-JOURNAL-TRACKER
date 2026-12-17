module.exports = {
  apps: [
    {
      name: "twj-ad-tracker",
      script: "node",
      args: "--env-file-if-exists=.env .next/standalone/server.js",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        HOSTNAME: "0.0.0.0",
        TZ: "Asia/Kolkata",
        DATABASE_PATH: "./data/tracker.db",
      },
    },
  ],
};
