// configuracion de pm2 para produccion: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'whatagenda',
      script: 'main.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
