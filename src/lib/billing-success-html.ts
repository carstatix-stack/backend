export function billingSuccessHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Payment successful — Car Statix</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b1220; color: #f8fafc;
      display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; }
    .card { background: #111827; border-radius: 16px; padding: 32px; max-width: 420px;
      text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,.35); }
    h1 { font-size: 1.4rem; margin: 0 0 12px; }
    p { color: #94a3b8; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Payment successful</h1>
    <p>Your Car Statix paid plan is now active. You can return to the app — your quota will refresh automatically.</p>
  </div>
</body>
</html>`;
}

export function billingCancelHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Payment canceled — Car Statix</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b1220; color: #f8fafc;
      display: flex; min-height: 100vh; align-items: center; justify-content: center; margin: 0; }
    .card { background: #111827; border-radius: 16px; padding: 32px; max-width: 420px;
      text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,.35); }
    h1 { font-size: 1.4rem; margin: 0 0 12px; }
    p { color: #94a3b8; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Payment canceled</h1>
    <p>No charge was made. Return to the Car Statix app to continue on the free trial or try again.</p>
  </div>
</body>
</html>`;
}
