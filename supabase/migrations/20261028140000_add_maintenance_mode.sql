create table if not exists private.service_settings (
  id boolean primary key default true check (id),
  maintenance_enabled boolean not null default false,
  maintenance_message text not null default '더 안정적인 서비스를 위해 점검 중입니다.',
  maintenance_until timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into private.service_settings(id) values(true) on conflict(id) do nothing;
revoke all on private.service_settings from public, anon, authenticated;

create or replace function public.service_status()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'maintenanceEnabled', maintenance_enabled,
    'message', maintenance_message,
    'until', maintenance_until,
    'updatedAt', updated_at
  ) from private.service_settings where id=true;
$$;

create or replace function public.student_admin_set_maintenance(
  p_session_token text,
  p_enabled boolean,
  p_message text default null,
  p_until timestamptz default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare admin_id text; cleaned_message text;
begin
  admin_id:=private.student_admin_for_session(p_session_token);
  if admin_id is null then raise exception '학생 관리자 권한이 필요합니다.'; end if;
  cleaned_message:=left(nullif(btrim(coalesce(p_message,'')),''),300);
  if p_enabled and cleaned_message is null then raise exception '점검 안내 문구를 입력해 주세요.'; end if;
  if p_until is not null and p_until <= now() then raise exception '예상 종료 시각은 현재보다 뒤여야 합니다.'; end if;
  update private.service_settings set maintenance_enabled=p_enabled,
    maintenance_message=coalesce(cleaned_message,maintenance_message), maintenance_until=case when p_enabled then p_until else null end,
    updated_at=now(),updated_by=admin_id where id=true;
  insert into public.admin_audit_log(admin_id,action,target,detail) values(admin_id,case when p_enabled then 'maintenance-enable' else 'maintenance-disable' end,'service',coalesce(cleaned_message,'정상 운영'));
  return public.service_status();
end $$;

revoke all on function public.service_status() from public;
revoke all on function public.student_admin_set_maintenance(text,boolean,text,timestamptz) from public;
grant execute on function public.service_status() to anon, authenticated;
grant execute on function public.student_admin_set_maintenance(text,boolean,text,timestamptz) to anon, authenticated;
