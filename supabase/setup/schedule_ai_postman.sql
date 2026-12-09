-- Run ONCE in the Supabase SQL editor, after the ai-postman Edge Function is deployed.
-- It calls the function every minute. Replace the two placeholders first:
--   <PROJECT_REF>  your project id (the part before .supabase.co)
--   <CRON_SECRET>  the same random text you saved as the CRON_SECRET function secret
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<CRON_SECRET>', 'ai_postman_cron_secret');

select cron.unschedule('ai-postman') where exists (select 1 from cron.job where jobname = 'ai-postman');
select cron.schedule('ai-postman', '* * * * *', $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/ai-postman',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ai_postman_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$$);
