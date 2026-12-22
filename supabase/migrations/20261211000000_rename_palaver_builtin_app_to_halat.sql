-- Palaver renamed to Halat (founder decision, pure rename — no feature
-- change). No table/column is literally named "palaver": app_key is a
-- generic text column on kebu_builtin_app_installs, with the app's name
-- as one allowed value under a CHECK constraint. Update any existing
-- installs to the new value first, then narrow the constraint so new
-- rows can no longer be written with the old value.
update public.kebu_builtin_app_installs set app_key = 'halat' where app_key = 'palaver';

alter table public.kebu_builtin_app_installs
  drop constraint if exists kebu_builtin_app_installs_app_key_check;
alter table public.kebu_builtin_app_installs
  add constraint kebu_builtin_app_installs_app_key_check
  check(app_key in ('live-rooms','friends','liguey','halat'));
