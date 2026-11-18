def sub(p, pairs):
    s = open(p, encoding='utf-8').read()
    for a, b in pairs:
        assert a in s, (p, a[:60])
        s = s.replace(a, b, 1)
    open(p, 'w', encoding='utf-8').write(s)

def append_before_end(p, block):
    s = open(p, encoding='utf-8').read().rstrip()
    assert s.endswith('});')
    open(p, 'w', encoding='utf-8').write(s[:-3] + block + '});\n')

# I2 + I3 (auth)
append_before_end('server/test/auth.test.ts', """
  it('known_email_response_does_not_wait_for_mail_delivery', async () => {
    const hang = Fastify();
    registerAuth(hang, { allowedEmails: [EMAIL], sessionSecret: 'x'.repeat(32), mailer: { sendCode: () => new Promise(() => {}) }, now: () => clock, secureCookie: false });
    await hang.ready();
    const res = await Promise.race([
      hang.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } }),
      new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 500)),
    ]);
    expect(res).not.toBe('timeout');
    expect((res as { statusCode: number }).statusCode).toBe(204);
    await hang.close();
  });

  it('random_unknown_emails_hit_the_ip_limit_and_do_not_grow_memory', async () => {
    const guarded = Fastify();
    const handle = registerAuth(guarded, { allowedEmails: [EMAIL], sessionSecret: 'x'.repeat(32), mailer, now: () => clock, secureCookie: false });
    await guarded.ready();
    const codes: number[] = [];
    for (let i = 0; i < 100; i++) {
      const r = await guarded.inject({ method: 'POST', url: '/auth/request', payload: { email: `x${i}@mstiautomacao.com.br` } });
      codes.push(r.statusCode);
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(70);
    expect(handle.stats().buckets).toBeLessThanOrEqual(2);
    await guarded.close();
  });

  it('expired_buckets_are_swept', async () => {
    const swept = Fastify();
    const handle = registerAuth(swept, { allowedEmails: [EMAIL], sessionSecret: 'x'.repeat(32), mailer, now: () => clock, secureCookie: false });
    await swept.ready();
    await swept.inject({ method: 'POST', url: '/auth/request', payload: { email: EMAIL } });
    expect(handle.stats().buckets).toBeGreaterThan(0);
    clock += 16 * 60_000;
    await swept.inject({ method: 'POST', url: '/auth/request', payload: { email: 'other@mstiautomacao.com.br' } });
    expect(handle.stats().buckets).toBeLessThanOrEqual(1);
    await swept.close();
  });
""")

# I4 (http close with open stream)
append_before_end('server/test/http.test.ts', """
  it('close_completes_promptly_even_with_an_open_stream', async () => {
    const { app, cookie } = await setup();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const res = await fetch(`http://127.0.0.1:${port}/api/stream`, { headers: { cookie } });
    const reader = res.body!.getReader();
    await reader.read();
    const started = Date.now();
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 3000))]);
    expect(Date.now() - started).toBeLessThan(1500);
    reader.cancel().catch(() => undefined);
  });
""")

# I5 (phone-like names)
append_before_end('server/test/wootdesk.test.ts', """
  it('contact_name_that_is_a_phone_number_is_hidden', async () => {
    const list = { data: { meta: {}, payload: [
      { id: 8, waiting_since: 1795007100, meta: { assignee: { name: 'Rildo' }, sender: { name: '+55 11 99999-0001' } } },
      { id: 9, waiting_since: 1795007100, meta: { assignee: { name: 'Rildo' }, sender: { name: '5511999990002' } } },
    ] } };
    const { fetchFn } = router({ list: json(list) });
    const { sla } = await createWootdeskCollector(cfg, fetchFn, NOW).collect();
    expect(sla.overdue.map((c) => c.contact)).toEqual([null, null]);
    expect(JSON.stringify(sla)).not.toMatch(/99999-0001|5511999990002/);
  });
""")
append_before_end('server/test/conversationRoute.test.ts', """
  it('sender_name_that_is_a_phone_number_becomes_generic_label', async () => {
    const payload = [{ id: 1, message_type: 0, private: false, content: 'oi', created_at: 1, sender: { name: '+55 11 99999-0001' } }];
    const out = await createMessagesFetcher(cfg, raw(payload))(9);
    expect(out[0]!.who).toBe('Cliente');
    expect(JSON.stringify(out)).not.toContain('99999-0001');
  });
""")

# I1 (expired session on stream reconnect)
append_before_end('web/src/hooks/useSnapshot.test.ts', """
  it('stream_error_with_expired_session_shows_login_and_stops_retrying', async () => {
    const f = vi.fn().mockResolvedValueOnce({ status: 200 }).mockResolvedValue({ status: 401 });
    vi.stubGlobal('fetch', f);
    const { result } = renderHook(() => useSnapshot((url) => new FakeES(url)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => FakeES.instances[0]!.onerror?.());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000);
    });
    expect(result.current.authRequired).toBe(true);
    expect(FakeES.instances).toHaveLength(1);
  });
""")
print('ok')
