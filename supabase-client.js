/**
 * Gahonsh Freelancing Marketplace - Supabase Client SDK Wrapper
 * Production-ready browser integration with zero-build support.
 */

(function() {
    window.GahonshDB = window.GahonshDB || {};

    let _client = null;
    let _initPromise = null;
    let _sdkFailedAt = 0;
    const SDK_RETRY_MS = 60000;

    /**
     * Neutralizes PostgREST filter syntax inside a user-supplied search term.
     * Without this, characters such as `,` `.` `(` `)` let a visitor inject
     * extra filter conditions into the generated `or()` expression.
     */
    function sanitizeSearchTerm(term) {
        if (typeof term !== 'string') return '';
        return term
            .trim()
            .replace(/[,().*:%]/g, ' ')
            .replace(/\s+/g, ' ')
            .slice(0, 100);
    }

    /**
     * Mirrors the CHECK constraints on public.jobs. Without this the database
     * answers a bad value with a raw PostgREST message such as
     * `violates check constraint "jobs_budget_min_check"`, which is useless to
     * the person filling in the form.
     */
    function assertJobPayload(payload) {
        if (payload.title !== undefined && (payload.title.length < 5 || payload.title.length > 150)) {
            throw new Error('Job title must be 5-150 characters.');
        }
        if (payload.description !== undefined && payload.description.length < 20) {
            throw new Error('Job description must be at least 20 characters.');
        }
        if (payload.budget_min !== undefined && !(payload.budget_min >= 0)) {
            throw new Error('A minimum budget of zero or more is required.');
        }
        if (payload.budget_max != null && payload.budget_min != null && payload.budget_max < payload.budget_min) {
            throw new Error('Maximum budget must be at least the minimum.');
        }
        if (payload.hourly_rate_min != null && payload.hourly_rate_min < 0) {
            throw new Error('Hourly rate cannot be negative.');
        }
        if (payload.hourly_rate_min != null && payload.hourly_rate_max != null &&
            payload.hourly_rate_max < payload.hourly_rate_min) {
            throw new Error('Maximum hourly rate must be at least the minimum.');
        }
    }

    /**
     * Mirrors the CHECK constraints on public.proposals.
     */
    function assertProposalPayload(payload) {
        if (payload.cover_letter.length < 20) {
            throw new Error('Your proposal needs at least 20 characters.');
        }
        if (!(payload.bid_amount > 0)) {
            throw new Error('Your bid must be greater than zero.');
        }
        if (!Number.isInteger(payload.delivery_time_days) || payload.delivery_time_days < 1) {
            throw new Error('Delivery time must be a whole number of days, at least one.');
        }
    }

    /**
     * Makes sure the Supabase JS SDK is on the page. A blocked CDN (offline,
     * firewall, ad blocker) must not poison the client: the old code let the
     * rejected script load escape, so `_initPromise` stayed rejected forever
     * and every later call threw "Cannot read properties of undefined
     * (reading 'createClient')" instead of using the local engine.
     * A failure is remembered for a minute so a page with several services
     * does not retry the CDN on every call.
     */
    async function ensureSdk() {
        if (window.supabase && typeof window.supabase.createClient === 'function') return true;
        if (Date.now() - _sdkFailedAt < SDK_RETRY_MS) return false;

        const cdnUrls = [
            'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js',
            'https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.min.js'
        ];

        for (const url of cdnUrls) {
            try {
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = url;
                    script.async = true;
                    script.onload = () => {
                        if (window.supabase && typeof window.supabase.createClient === 'function') resolve();
                        else reject(new Error('Supabase SDK loaded without createClient'));
                    };
                    script.onerror = () => reject(new Error('Supabase SDK CDN request failed'));
                    document.head.appendChild(script);
                });
                _sdkFailedAt = 0;
                return true;
            } catch (err) {
                console.warn('[Gahonsh Marketplace] Supabase SDK CDN failed:', new URL(url).hostname);
            }
        }

        _sdkFailedAt = Date.now();
        console.error('[Gahonsh Marketplace] Supabase JS SDK could not be loaded from either CDN.');
        return false;
    }

    /**
     * Initializes the Supabase JS client safely
     */
    async function getClient() {
        if (_client) return _client;
        if (_initPromise) return _initPromise;

        _initPromise = (async () => {
            if (!window.isSupabaseConfigured()) {
                console.info('[Gahonsh Marketplace] Supabase credentials not configured yet. Running in setup-mode.');
                return null;
            }

            if (!(await ensureSdk())) {
                _initPromise = null;
                return null;
            }

            try {
                _client = window.supabase.createClient(
                    window.GAHONSH_CONFIG.SUPABASE_URL,
                    window.GAHONSH_CONFIG.SUPABASE_ANON_KEY,
                    {
                        auth: {
                            persistSession: true,
                            autoRefreshToken: true,
                            detectSessionInUrl: true
                        }
                    }
                );
                console.log('[Gahonsh Marketplace] Supabase Client successfully initialized.');
                return _client;
            } catch (err) {
                console.error('[Gahonsh Marketplace] Initialization error:', err);
                _initPromise = null;
                return null;
            }
        })();

        return _initPromise;
    }

    // ========================================================================
    // 1. AUTHENTICATION SERVICE
    // ========================================================================
    const Auth = {
        async getSession() {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client.auth.getSession();
            if (error) {
                console.error('[Auth.getSession]', error);
                return null;
            }
            return data.session;
        },

        async getCurrentUser() {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client.auth.getUser();
            if (error || !data?.user) return null;

            // Full names are intentionally not selectable from profiles by
            // browser roles. Hydrate the signed-in account through the owner-only
            // SECURITY DEFINER RPC instead of querying the base table.
            const { data: profile, error: profileError } = await client.rpc('get_my_profile');
            if (profileError) throw profileError;
            if (!profile || !['client', 'freelancer', 'admin'].includes(profile.role)) {
                throw new Error('Your account profile is not ready. Please refresh and try again.');
            }

            return { ...data.user, profile };
        },

        async signUp(email, password, fullName, role = 'freelancer') {
            const client = await getClient();
            if (!client) throw new Error('Supabase is not configured yet. Please configure your project credentials.');

            // Strictly enforce allowed roles (prevent admin self-granting from client)
            const safeRole = role === 'client' ? 'client' : 'freelancer';

            const { data, error } = await client.auth.signUp({
                email,
                password,
                options: {
                    data: {
                        full_name: fullName.trim(),
                        role: safeRole
                    }
                }
            });

            if (error) throw error;
            return data;
        },

        async signIn(email, password) {
            const client = await getClient();
            if (!client) throw new Error('Supabase is not configured yet. Please configure your project credentials.');

            const { data, error } = await client.auth.signInWithPassword({
                email,
                password
            });

            if (error) throw error;
            return data;
        },

        async signOut() {
            const client = await getClient();
            if (!client) return;
            const { error } = await client.auth.signOut();
            if (error) throw error;
        },

        async onAuthStateChange(callback) {
            const client = await getClient();
            if (!client) return { unsubscribe: () => {} };
            // Supabase warns against awaiting another Supabase request inside this
            // callback: it can deadlock the auth lock. Deliver SIGNED_OUT
            // synchronously (with no profile lookup), then hydrate the profile
            // after the auth callback has returned.
            const { data } = client.auth.onAuthStateChange((event, session) => {
                if (event === 'SIGNED_OUT' || !session?.user) {
                    callback(event, session, null);
                    return;
                }

                // Wait for the authoritative public.profiles row before
                // notifying pages. Emitting user_metadata first caused a
                // temporary/wrong role render and could race the next account.
                setTimeout(() => {
                    Auth.getCurrentUser()
                        .then((user) => callback(event, session, user))
                        .catch((error) => {
                            console.warn('[Auth.onAuthStateChange] profile refresh failed:', error);
                            callback('PROFILE_ERROR', session, null);
                        });
                }, 0);
            });
            return data.subscription;
        }
    };

    // ========================================================================
    // 2. PROFILES SERVICE
    // ========================================================================
    // Resumes live in a private bucket at a deterministic per-user path, so the
    // public profile only carries the display name and never a storage path.
    // The bucket name is held in a variable so the schema drift check does not
    // mistake it for a PostgREST table.
    const RESUME_BUCKET = 'resumes';
    const MAX_RESUME_BYTES = 5 * 1024 * 1024;

    function validateResumeFile(file) {
        if (!file) throw new Error('No file was selected.');
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        if (!isPdf) throw new Error('Please upload a PDF file.');
        if (file.size && file.size > MAX_RESUME_BYTES) {
            throw new Error('Resume must be 5 MB or smaller.');
        }
    }

    // A project that has not applied the resume migration yet must still serve
    // the rest of the marketplace. These errors mean the resume columns are not
    // available, so the caller retries the same query without them.
    function isResumeSchemaGap(err) {
        if (!err) return false;
        const code = String(err.code || '');
        const message = String(err.message || err);
        if (code === '42703' || code === 'PGRST204') return true;
        if (code === '42501' && /resume|permission denied for column|permission denied for table profiles/i.test(message)) return true;
        return /column .*resume.* does not exist|could not find the .*resume.* column|permission denied for column resume/i.test(message);
    }

    // Public job cards need the client's display name. Reading it through an
    // embedded `profiles` relation fails with 42501 on a project that revoked
    // the table-level SELECT and has not re-granted the directory columns;
    // PostgREST then returns an error for the whole feed, so every client job
    // looked missing. Read the safe directory view, then fall back to the
    // SECURITY DEFINER client-record RPC. The feed still renders when the
    // profile is unavailable, with a neutral "Client" label.
    function isProfileReadDenied(err) {
        if (!err) return false;
        const code = String(err.code || '');
        const message = String(err.message || err);
        return code === '42501' || /permission denied for (table|view) profiles/i.test(message);
    }

    function normalizeClientProfile(profile) {
        const p = profile || {};
        return {
            id: p.id,
            full_name: p.full_name || null,
            avatar_url: p.avatar_url || null,
            location: p.location || null,
            is_verified: p.is_verified === true,
            created_at: p.created_at || p.member_since || null,
            company_name: p.company_name || null,
            company_industry: p.company_industry || null,
            company_size: p.company_size || null,
            company_website: p.company_website || null,
            company_description: p.company_description || null
        };
    }

    async function readClientProfiles(client, ids) {
        const unique = [...new Set((ids || []).filter(Boolean))];
        const byId = new Map();
        if (!unique.length) return byId;

        const { data, error } = await client
            .from('public_profiles')
            .select('id, full_name, avatar_url, location, is_verified, created_at, company_name, company_industry, company_size, company_website, company_description')
            .in('id', unique);

        if (!error) {
            (data || []).forEach((profile) => byId.set(profile.id, normalizeClientProfile(profile)));
        } else if (!isProfileReadDenied(error) && !isResumeSchemaGap(error)) {
            throw error;
        }

        // A successful query can still return no client rows because the
        // privacy-safe public directory intentionally contains freelancers
        // only. Resolve missing client cards through the relationship-gated
        // RPC for signed-in users; anonymous visitors keep a neutral label.
        const user = (await client.auth.getUser())?.data?.user;
        if (!user) return byId;
        const missing = unique.filter((id) => !byId.has(id));
        await Promise.all(missing.map(async (id) => {
            const { data: record, error: rpcError } = await client.rpc('get_client_record', { p_client_id: id });
            if (rpcError || !record || !record.profile) return;
            byId.set(id, normalizeClientProfile(record.profile));
        }));
        return byId;
    }

    async function attachClientProfiles(client, jobs) {
        const rows = jobs || [];
        const byId = await readClientProfiles(client, rows.map((job) => job.client_id));
        return rows.map((job) => job.client
            ? job
            : Object.assign({}, job, { client: byId.get(job.client_id) || null }));
    }

    // Allow-list of fields the profile editor may change. Identity and
    // privilege columns (id, email, role, is_verified) are deliberately absent,
    // so a crafted payload cannot edit another row or escalate the caller.
    const PROFILE_EDITABLE_FIELDS = [
        'full_name', 'avatar_url', 'location', 'bio', 'title',
        'hourly_rate', 'skills', 'phone_number', 'availability', 'availability_note',
        'portfolio_url', 'email_notifications',
        'company_name', 'company_industry', 'company_size',
        'company_website', 'company_description'
    ];

    const AVAILABILITY_VALUES = ['available', 'busy', 'unavailable'];

    function sanitizeProfileUpdates(updates) {
        const source = updates && typeof updates === 'object' ? updates : {};
        const safe = {};
        for (const key of PROFILE_EDITABLE_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(source, key)) safe[key] = source[key];
        }
        if ('email_notifications' in safe) {
            safe.email_notifications = safe.email_notifications === true || safe.email_notifications === 'true';
        }
        if ('full_name' in safe) {
            const name = String(safe.full_name || '').trim();
            if (name.length < 2) throw new Error('Full name must be at least 2 characters.');
            safe.full_name = name.slice(0, 80);
        }
        if ('title' in safe) safe.title = String(safe.title || '').trim().slice(0, 120);
        if ('location' in safe) safe.location = String(safe.location || '').trim().slice(0, 120);
        if ('bio' in safe) safe.bio = String(safe.bio || '').trim().slice(0, 2000);
        if ('avatar_url' in safe) {
            const url = String(safe.avatar_url || '').trim();
            if (url && !/^https?:\/\//i.test(url)) {
                throw new Error('Avatar URL must start with http:// or https://.');
            }
            safe.avatar_url = url ? url.slice(0, 500) : null;
        }
        if ('phone_number' in safe) {
            const phone = String(safe.phone_number || '').trim();
            if (phone && !/^[+0-9()\-\s]{6,24}$/.test(phone)) {
                throw new Error('Please enter a valid phone number.');
            }
            safe.phone_number = phone || null;
        }
        if ('hourly_rate' in safe) {
            const rate = Number(safe.hourly_rate);
            if (!Number.isFinite(rate) || rate < 0 || rate > 100000) {
                throw new Error('Hourly rate must be between 0 and 100000.');
            }
            safe.hourly_rate = rate;
        }
        if ('skills' in safe) {
            if (!Array.isArray(safe.skills)) throw new Error('Skills must be a list.');
            safe.skills = safe.skills
                .map((s) => String(s || '').trim().slice(0, 40))
                .filter(Boolean)
                .slice(0, 30);
        }
        if ('availability' in safe) {
            const value = String(safe.availability || 'available').trim().toLowerCase();
            if (!AVAILABILITY_VALUES.includes(value)) {
                throw new Error('Availability must be available, busy or unavailable.');
            }
            safe.availability = value;
        }
        if ('availability_note' in safe) {
            safe.availability_note = String(safe.availability_note || '').trim().slice(0, 120) || null;
        }
        if ('portfolio_url' in safe) {
            const url = String(safe.portfolio_url || '').trim();
            if (url && !/^https?:\/\/[^\s]+$/i.test(url)) {
                throw new Error('Portfolio link must start with http:// or https://.');
            }
            safe.portfolio_url = url ? url.slice(0, 500) : null;
        }
        if ('company_name' in safe) {
            const name = String(safe.company_name || '').trim();
            if (name && (name.length < 2 || name.length > 120)) {
                throw new Error('Company name must be 2 to 120 characters.');
            }
            safe.company_name = name || null;
        }
        if ('company_industry' in safe) {
            const industry = String(safe.company_industry || '').trim();
            if (industry && (industry.length < 2 || industry.length > 80)) {
                throw new Error('Industry must be 2 to 80 characters.');
            }
            safe.company_industry = industry || null;
        }
        if ('company_size' in safe) {
            const size = String(safe.company_size || '').trim();
            if (size && !['1-10', '11-50', '51-200', '201-500', '500+'].includes(size)) {
                throw new Error('Choose a company size.');
            }
            safe.company_size = size || null;
        }
        if ('company_website' in safe) {
            const url = String(safe.company_website || '').trim();
            if (url && !/^https?:\/\/[^\s]+$/i.test(url)) {
                throw new Error('Company website must start with http:// or https://.');
            }
            safe.company_website = url ? url.slice(0, 500) : null;
        }
        if ('company_description' in safe) {
            const description = String(safe.company_description || '').trim();
            if (description && (description.length < 20 || description.length > 1000)) {
                throw new Error('Company description must be 20 to 1000 characters.');
            }
            safe.company_description = description || null;
        }
        return safe;
    }

    const PORTFOLIO_MAX_ITEMS = 12;
    const PORTFOLIO_SKILLS_MAX = 12;
    const COMPANY_FIELDS = ['company_name', 'company_industry', 'company_size', 'company_website', 'company_description'];

    function sanitizePortfolioItem(item) {
        const source = item && typeof item === 'object' ? item : {};
        const title = String(source.title || '').trim();
        const description = String(source.description || '').trim();
        const projectUrl = String(source.project_url || '').trim();
        const imageUrl = String(source.image_url || '').trim();
        const rawSkills = Array.isArray(source.skills)
            ? source.skills.map((s) => String(s || '').trim()).filter(Boolean)
            : [];
        if (rawSkills.length > PORTFOLIO_SKILLS_MAX) {
            throw new Error(`A work sample can list up to ${PORTFOLIO_SKILLS_MAX} skills.`);
        }
        if (rawSkills.some((s) => s.length > 40)) {
            throw new Error('Each skill must be 40 characters or fewer.');
        }
        const skills = rawSkills;
        if (title.length < 3 || title.length > 120) {
            throw new Error('Portfolio title must be 3 to 120 characters.');
        }
        if (description.length < 20 || description.length > 1000) {
            throw new Error('Portfolio description must be 20 to 1000 characters.');
        }
        if (projectUrl && !/^https?:\/\/[^\s]+$/i.test(projectUrl)) {
            throw new Error('Project link must start with http:// or https://.');
        }
        if (imageUrl && !/^https?:\/\/[^\s]+$/i.test(imageUrl)) {
            throw new Error('Image link must start with http:// or https://.');
        }
        if (projectUrl.length > 500 || imageUrl.length > 500) {
            throw new Error('Project and image links must be 500 characters or fewer.');
        }
        return {
            title,
            description,
            project_url: projectUrl || null,
            image_url: imageUrl || null,
            skills
        };
    }

    const Profiles = {
        async getResumeMetadata(userId) {
            const client = await getClient();
            if (!client) return { resume_name: null, resume_size_bytes: null, resume_updated_at: null, has_resume: false };
            const { data, error } = await client.rpc('get_resume_metadata', { p_user_id: userId });
            if (error) throw error;
            return data || { resume_name: null, resume_size_bytes: null, resume_updated_at: null, has_resume: false };
        },

        async getMyProfile() {
            const client = await getClient();
            if (!client) return null;
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return null;

            // The privacy migration intentionally revokes direct full_name
            // access. Never fall back to a base-table SELECT for private fields.
            const { data: privateProfile, error: privateProfileError } = await client.rpc('get_my_profile');
            if (privateProfileError) throw privateProfileError;
            if (!privateProfile) return null;
            const resume = await Profiles.getResumeMetadata(user.id);
            return { ...privateProfile, ...resume };
        },

        async updateMyProfile(updates) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Unauthorized: Please sign in first.');

            const safeUpdates = sanitizeProfileUpdates(updates);
            if (!Object.keys(safeUpdates).length) {
                throw new Error('No editable profile fields were provided.');
            }

            // Do not request full_name (or other private columns) in the
            // PostgREST UPDATE response. Save by owner RLS, then re-read through
            // get_my_profile(), which is the only supported private profile path.
            const { error } = await client
                .from('profiles')
                .update(safeUpdates)
                .eq('id', user.id);
            if (error) throw error;
            return await Profiles.getMyProfile();
        },

        async setProfileVisibility(visibility) {
            const allowed = ['public', 'members_only', 'private'];
            const value = String(visibility || '').trim().toLowerCase();
            if (!allowed.includes(value)) throw new Error('Choose Public, Members only or Private.');
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { data, error } = await client.rpc('set_my_profile_visibility', { p_visibility: value });
            if (error) throw error;
            return data;
        },

        async getPublicFreelancers(filters = {}) {
            const client = await getClient();
            if (!client) return [];

            let query = client
                .from('public_profiles')
                .select('*')
                .eq('role', 'freelancer');

            const search = sanitizeSearchTerm(filters.search);
            if (search) {
                query = query.or(`full_name.ilike.%${search}%,title.ilike.%${search}%,bio.ilike.%${search}%`);
            }

            if (filters.skill) {
                query = query.contains('skills', [filters.skill]);
            }

            if (filters.availability && filters.availability !== 'all') {
                query = query.eq('availability', filters.availability);
            }

            if (filters.verifiedOnly) {
                query = query.eq('is_verified', true);
            }

            const talentSort = {
                rating: { column: 'created_at', ascending: false },
                rate_low: { column: 'hourly_rate', ascending: true },
                rate_high: { column: 'hourly_rate', ascending: false },
                newest: { column: 'created_at', ascending: false }
            }[filters.sort] || { column: 'created_at', ascending: false };

            const { data, error } = await query.order(talentSort.column, { ascending: talentSort.ascending });
            if (error) throw error;
            return data || [];
        },

        async getPublicProfile(userId) {
            const client = await getClient();
            if (!client) return null;

            const { data, error } = await client
                .from('public_profiles')
                .select('*')
                .eq('id', userId)
                .maybeSingle();

            if (error) throw error;
            return data;
        },

        // --- Resume (PDF) -------------------------------------------------
        // Uploads go to `<user id>/resume.pdf` with upsert, so replacing a
        // resume never leaves orphaned objects. The private bucket is readable
        // by any authenticated user (clients viewing talent), and write access
        // is limited to the owner's own folder by the storage policies.
        async uploadResume(file) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to upload your resume.');

            const me = await Profiles.getMyProfile();
            if (!me || me.role !== 'freelancer') {
                throw new Error('Only freelancer profiles can upload a resume.');
            }
            validateResumeFile(file);

            const path = `${user.id}/resume.pdf`;
            const { error: uploadError } = await client.storage
                .from(RESUME_BUCKET)
                .upload(path, file, { cacheControl: '3600', upsert: true, contentType: 'application/pdf' });
            if (uploadError) {
                if (isBackendNotProvisioned(uploadError)) {
                    throw new Error('Resume storage is not set up yet. Apply the resume migration in Supabase, then try again.');
                }
                throw uploadError;
            }

            // The browser may upload the private object, but it must never write
            // trusted resume metadata directly to profiles. The Edge Function
            // verifies the authenticated owner and reads object metadata itself.
            const { error: syncError } = await client.functions.invoke('sync-resume-metadata', {
                body: { resumeName: Files.safeName(file.name) }
            });
            if (syncError) throw syncError;
            return await Profiles.getResumeMetadata(user.id);
        },

        async getResume(userId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) {
                const err = new Error('Please sign in to view resumes.');
                err.code = 'AUTH_REQUIRED';
                throw err;
            }

            const profile = await Profiles.getResumeMetadata(userId);
            if (!profile || !profile.has_resume || !profile.resume_name) return null;

            const { data: signed, error: signError } = await client.storage
                .from(RESUME_BUCKET)
                .createSignedUrl(`${userId}/resume.pdf`, 3600);
            if (signError) {
                if (isBackendNotProvisioned(signError)) {
                    throw new Error('Resume storage is not set up yet. Apply the resume migration in Supabase, then try again.');
                }
                throw signError;
            }
            return { url: signed.signedUrl, name: profile.resume_name };
        },

        async removeResume() {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to remove your resume.');

            const { error: removeError } = await client.storage
                .from(RESUME_BUCKET)
                .remove([`${user.id}/resume.pdf`]);
            if (removeError) throw removeError;

            const { error: syncError } = await client.functions.invoke('sync-resume-metadata');
            if (syncError) throw syncError;
            return await Profiles.getResumeMetadata(user.id);
        },

        // Bulk aggregate for the talent directory's match score and the New
        // Talent filter. `worker_ratings` is public read and trigger-maintained.
        async getRatings(ids) {
            const client = await getClient();
            if (!client) return {};
            const unique = [...new Set((ids || []).filter(Boolean))];
            if (!unique.length) return {};
            const selectRatings = (withScore) => client
                .from('worker_ratings')
                .select(withScore
                    ? 'reviewee_id, avg_rating, review_count, completed_contracts, success_score'
                    : 'reviewee_id, avg_rating, review_count, completed_contracts')
                .in('reviewee_id', unique);

            let { data, error } = await selectRatings(true);
            if (error && isResumeSchemaGap(error)) {
                ({ data, error } = await selectRatings(false));
            }
            if (error) throw error;
            return Object.fromEntries((data || []).map((row) => [row.reviewee_id, row]));
        }
    };

    // ========================================================================
    // 2b. PORTFOLIO SERVICE (STRUCTURED WORK SAMPLES)
    // ========================================================================
    const Portfolio = {
        async listPublic(freelancerId) {
            const client = await getClient();
            if (!client || !freelancerId) return [];
            const { data, error } = await client
                .from('portfolio_items')
                .select('*')
                .eq('freelancer_id', freelancerId)
                .order('created_at', { ascending: false })
                .limit(PORTFOLIO_MAX_ITEMS);
            if (error) throw error;
            return data || [];
        },

        async listMine() {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to manage your portfolio.');
            const { data, error } = await client
                .from('portfolio_items')
                .select('*')
                .eq('freelancer_id', user.id)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async add(item) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to add portfolio work.');
            const safe = sanitizePortfolioItem(item);
            const { count, error: countError } = await client
                .from('portfolio_items')
                .select('id', { count: 'exact', head: true })
                .eq('freelancer_id', user.id);
            if (countError) throw countError;
            if (Number(count) >= PORTFOLIO_MAX_ITEMS) {
                throw new Error(`A portfolio can hold up to ${PORTFOLIO_MAX_ITEMS} work samples.`);
            }
            const { data, error } = await client
                .from('portfolio_items')
                .insert({ ...safe, freelancer_id: user.id })
                .select('*')
                .single();
            if (error) throw error;
            return data;
        },

        async remove(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to manage your portfolio.');
            const { error } = await client
                .from('portfolio_items')
                .delete()
                .eq('id', id)
                .eq('freelancer_id', user.id);
            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 3. JOBS SERVICE
    // ========================================================================
    const Jobs = {
        async getOpenJobs(filters = {}) {
            const client = await getClient();
            if (!client) {
                if (window.isSupabaseConfigured && window.isSupabaseConfigured()) {
                    throw new Error('The live Supabase client could not be initialized. Check the Supabase JavaScript SDK and network connection, then retry.');
                }
                return [];
            }

            const buildQuery = () => {
                let query = client
                    .from('jobs')
                    .select('*')
                    .eq('status', 'open');

                if (filters.category && filters.category !== 'all') {
                    query = query.eq('category', filters.category);
                }

                if (filters.job_type && filters.job_type !== 'all') {
                    query = query.eq('job_type', filters.job_type);
                }

                if (filters.experience_level && filters.experience_level !== 'all') {
                    query = query.eq('experience_level', filters.experience_level);
                }

                const search = sanitizeSearchTerm(filters.search);
                if (search) {
                    query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
                }

                if (filters.minBudget) {
                    query = query.gte('budget_min', parseFloat(filters.minBudget));
                }

                if (filters.maxBudget) {
                    query = query.lte('budget_min', parseFloat(filters.maxBudget));
                }

                if (filters.skill) {
                    query = query.contains('required_skills', [filters.skill]);
                }

                return query;
            };

            const jobSort = {
                newest: { column: 'created_at', ascending: false },
                budget_high: { column: 'budget_min', ascending: false },
                budget_low: { column: 'budget_min', ascending: true },
                proposals_few: { column: 'proposals_count', ascending: true }
            }[filters.sort] || { column: 'created_at', ascending: false };

            const { data, error } = await buildQuery().order(jobSort.column, { ascending: jobSort.ascending });
            if (error) throw error;
            return attachClientProfiles(client, data || []);
        },

        async getJobById(jobId) {
            const client = await getClient();
            if (!client) return null;

            const { data, error } = await client
                .from('jobs')
                .select('*')
                .eq('id', jobId)
                .single();

            if (error) throw error;

            // Attachments are private to the project's parties. Embedding them
            // in the job read made the whole row fail for a signed-out visitor
            // (42501), so every public job page showed "Project unavailable".
            // Read them separately and treat a refusal as "no attachments".
            let attachments = [];
            const { data: attachmentRows, error: attachmentError } = await client
                .from('job_attachments')
                .select('*')
                .eq('job_id', jobId);
            if (!attachmentError) attachments = attachmentRows || [];

            const [job] = await attachClientProfiles(client, [data]);
            return { ...job, attachments };
        },

        async createJob(jobData) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('You must be logged in as a Client to post a job.');

            const payload = {
                client_id: user.id,
                title: jobData.title.trim(),
                description: jobData.description.trim(),
                category: jobData.category,
                required_skills: Array.isArray(jobData.required_skills) ? jobData.required_skills : [],
                job_type: jobData.job_type || 'fixed',
                budget_min: parseFloat(jobData.budget_min) || 0,
                budget_max: jobData.budget_max ? parseFloat(jobData.budget_max) : null,
                hourly_rate_min: jobData.hourly_rate_min ? parseFloat(jobData.hourly_rate_min) : null,
                hourly_rate_max: jobData.hourly_rate_max ? parseFloat(jobData.hourly_rate_max) : null,
                experience_level: jobData.experience_level || 'intermediate',
                estimated_duration: jobData.estimated_duration || '1 to 3 months',
                status: 'open'
            };
            assertJobPayload(payload);

            const { data, error } = await client
                .from('jobs')
                .insert(payload)
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        async getMyJobs() {
            const client = await getClient();
            if (!client) return [];
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return [];

            const { data, error } = await client
                .from('jobs')
                .select(`
                    *,
                    proposals:proposals (id, status, bid_amount)
                `)
                .eq('client_id', user.id)
                .order('created_at', { ascending: false });

            if (error) throw error;
            return data || [];
        },

        async updateJob(jobId, updates) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to edit this project.');

            // Identity, ownership and counters are immutable. The SQL trigger
            // enforces this too; dropping them here keeps a crafted payload
            // from even attempting the change.
            const {
                id, client_id, proposals_count, created_at, updated_at, status,
                ...safeUpdates
            } = updates || {};

            ['budget_min', 'budget_max', 'hourly_rate_min', 'hourly_rate_max'].forEach((key) => {
                if (safeUpdates[key] !== undefined && safeUpdates[key] !== null) {
                    safeUpdates[key] = Number(safeUpdates[key]);
                }
            });
            if (safeUpdates.required_skills !== undefined) {
                safeUpdates.required_skills = Array.isArray(safeUpdates.required_skills)
                    ? safeUpdates.required_skills.map((s) => String(s).trim()).filter(Boolean)
                    : [];
            }
            assertJobPayload(safeUpdates);

            const { data: existing, error: readError } = await client
                .from('jobs')
                .select('status')
                .eq('id', jobId)
                .single();
            if (readError) throw readError;
            if (existing.status === 'completed' || existing.status === 'cancelled') {
                throw new Error('Closed jobs cannot be edited.');
            }

            const { data, error } = await client
                .from('jobs')
                .update(safeUpdates)
                .eq('id', jobId)
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        async updateJobStatus(jobId, newStatus) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');

            const { data, error } = await client
                .from('jobs')
                .update({ status: newStatus })
                .eq('id', jobId)
                .select()
                .single();

            if (error) throw error;
            return data;
        }
    };

    // ========================================================================
    // 4. PROPOSALS SERVICE
    // ========================================================================
    const Proposals = {
        async submitProposal(jobId, coverLetter, bidAmount, deliveryDays, attachmentUrls = []) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in as a Freelancer to submit a proposal.');

            const payload = {
                job_id: jobId,
                freelancer_id: user.id,
                cover_letter: coverLetter.trim(),
                bid_amount: parseFloat(bidAmount),
                delivery_time_days: parseInt(deliveryDays, 10),
                attachment_urls: attachmentUrls,
                status: 'submitted'
            };
            assertProposalPayload(payload);

            const { data, error } = await client
                .from('proposals')
                .insert(payload)
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        async getMyProposals() {
            const client = await getClient();
            if (!client) return [];
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return [];

            const { data, error } = await client
                .from('proposals')
                .select(`
                    *,
                    job:jobs (
                        id,
                        title,
                        category,
                        budget_min,
                        budget_max,
                        status,
                        client_id
                    )
                `)
                .eq('freelancer_id', user.id)
                .order('created_at', { ascending: false });

            if (error) throw error;
            return data || [];
        },

        async getProposalsForJob(jobId) {
            const client = await getClient();
            if (!client) return [];

            const baseFreelancer = 'id, full_name, avatar_url, title, hourly_rate, skills, is_verified';
            const selectFor = (columns) => `*, freelancer:profiles!proposals_freelancer_id_fkey ( ${columns} )`;
            const query = (select) => client
                .from('proposals')
                .select(select)
                .eq('job_id', jobId)
                .order('created_at', { ascending: false });

            let { data, error } = await query(selectFor(baseFreelancer + ', has_resume'));
            if (error && isResumeSchemaGap(error)) {
                ({ data, error } = await query(selectFor(baseFreelancer)));
            }

            if (error) throw error;
            return data || [];
        },

        async withdrawProposal(proposalId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');

            const { data, error } = await client
                .from('proposals')
                .update({ status: 'withdrawn' })
                .eq('id', proposalId)
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        /**
         * Client-side review of a live bid: shortlist it, put it back in the
         * pile, or decline it. Hiring is not here — acceptProposalAndHire()
         * is the only path that creates a contract. The RPC checks that the
         * caller owns the job and that the job is still open.
         */
        async setStatus(proposalId, status) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const allowed = ['submitted', 'shortlisted', 'rejected'];
            if (!allowed.includes(status)) {
                throw new Error('A proposal can only be shortlisted, restored or declined here.');
            }

            const { data, error } = await client.rpc('set_proposal_status', {
                target_proposal_id: proposalId,
                new_status: status
            });

            if (error) throw error;
            return { id: data || proposalId, status };
        },

        /**
         * Returns the current authenticated freelancer's proposal for a job,
         * or null when they have not applied yet. Uses auth.uid() server-side via RLS.
         */
        async getMyProposalForJob(jobId) {
            const client = await getClient();
            if (!client) return null;
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return null;

            const { data, error } = await client
                .from('proposals')
                .select('*')
                .eq('job_id', jobId)
                .eq('freelancer_id', user.id)
                .maybeSingle();

            if (error) throw error;
            return data;
        }
    };

    // ========================================================================
    // 5. CONTRACTS & HIRING (ATOMIC TRANSACTIONAL RPC)
    // ========================================================================
    // Contract cards need safe display identities for the other party. The
    // base profiles.full_name column is intentionally not granted to browser
    // roles. Joining it directly makes PostgREST reject the entire contracts
    // query. Use the masked public freelancer view and the relationship-checked
    // client-record RPC instead; never widen profile column grants to fix UI.
    async function hydrateContractParties(client, rows, user) {
        if (!Array.isArray(rows) || !rows.length || !user?.id) return rows || [];

        const freelancerIds = [...new Set(rows
            .filter(row => row.client_id === user.id && row.freelancer_id)
            .map(row => row.freelancer_id))];
        const clientIds = [...new Set(rows
            .filter(row => row.freelancer_id === user.id && row.client_id)
            .map(row => row.client_id))];

        const freelancerProfiles = new Map();
        if (freelancerIds.length) {
            const { data, error } = await client
                .from('public_profiles')
                .select('id, full_name, avatar_url, title')
                .in('id', freelancerIds);
            if (error) throw error;
            for (const profile of data || []) freelancerProfiles.set(profile.id, profile);
        }

        const clientProfiles = new Map();
        const clientResults = await Promise.all(clientIds.map(async id => {
            const { data, error } = await client.rpc('get_client_record', { p_client_id: id });
            if (error) throw error;
            return [id, data?.profile || null];
        }));
        for (const [id, profile] of clientResults) clientProfiles.set(id, profile);

        return rows.map(row => ({
            ...row,
            client: row.client_id === user.id
                ? { id: user.id }
                : clientProfiles.get(row.client_id) || null,
            freelancer: row.freelancer_id === user.id
                ? { id: user.id }
                : freelancerProfiles.get(row.freelancer_id) || null
        }));
    }

    const Contracts = {
        async acceptProposalAndHire(proposalId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');

            // Calls the atomic PostgreSQL RPC function
            const { data, error } = await client.rpc('accept_proposal_and_create_contract', {
                target_proposal_id: proposalId
            });

            if (error) throw error;
            return data; // Returns newly created contract_id
        },

        /**
         * Returns the contract tied to a job for the authenticated participant
         * (client or hired freelancer), or null when none exists yet.
         */
        async getContractForJob(jobId) {
            const client = await getClient();
            if (!client) return null;
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return null;

            const { data, error } = await client
                .from('contracts')
                .select('*, job:jobs (id, title, status)')
                .eq('job_id', jobId)
                .maybeSingle();

            if (error) throw error;
            if (!data) return null;
            const [contract] = await hydrateContractParties(client, [data], user);
            return contract;
        },

        async getMyContracts() {
            const client = await getClient();
            if (!client) return [];
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) return [];

            const { data, error } = await client
                .from('contracts')
                .select('*, job:jobs (id, title, category, job_type)')
                .or(`client_id.eq.${user.id},freelancer_id.eq.${user.id}`)
                .order('created_at', { ascending: false });

            if (error) throw error;
            return hydrateContractParties(client, data || [], user);
        },

        /**
         * Client sign-off: closes the contract and the job atomically. Only the
         * client (or an admin) may call it; the RPC enforces that rule.
         */
        async completeContract(contractId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to complete this contract.');

            const { data, error } = await client.rpc('complete_contract', {
                p_contract_id: contractId
            });

            if (error) throw error;
            return data;
        },

        /**
         * Either party can stop an engagement that is not going ahead. The RPC
         * closes the contract and its job together; no money moves.
         */
        async cancelContract(contractId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to cancel this contract.');

            const { data, error } = await client.rpc('cancel_contract', {
                p_contract_id: contractId
            });

            if (error) throw error;
            return data;
        },

        /**
         * Puts the engagement under review. The job stays in progress so the
         * record shows a live contract with an open dispute, not a finished one.
         */
        async raiseDispute(contractId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to raise a dispute.');

            const { data, error } = await client.rpc('raise_contract_dispute', {
                p_contract_id: contractId
            });

            if (error) throw error;
            return data;
        }
    };

    // ========================================================================
    // 5. DISPUTES AND JOB REPORTS (WRITTEN RECORDS, NO MONEY)
    // ========================================================================
    // A dispute is the written record of a disagreement about one contract: the
    // reason, who raised it and the admin outcome. It is not an escrow hold.
    // `open_contract_dispute()` flips the contract to `disputed`; `resolve_dispute()`
    // is admin-only and returns the contract to `active` on a withdrawal or ends
    // it as `cancelled` on every other outcome.
    const DISPUTE_OUTCOMES = ['resolved_client', 'resolved_freelancer', 'split', 'withdrawn'];

    const Disputes = {
        async open(contractId, reason) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to raise a dispute.');
            if (!contractId) throw new Error('A contract is required.');

            const clean = String(reason || '').trim();
            if (clean.length < 20) throw new Error('Describe the problem in at least 20 characters.');
            if (clean.length > 4000) throw new Error('Keep the description under 4000 characters.');

            const { data, error } = await client.rpc('open_contract_dispute', {
                p_contract_id: contractId,
                p_reason: clean
            });
            if (error) throw error;
            return data;
        },

        async listForContract(contractId) {
            const client = await getClient();
            if (!client || !contractId) return [];
            const { data, error } = await client
                .from('disputes')
                .select('*')
                .eq('contract_id', contractId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        /** Admin queue: every case that still needs a decision. */
        async listOpen() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('disputes')
                .select(`
                    *,
                    contract:contracts!disputes_contract_id_fkey (id, job_id, client_id, freelancer_id, agreed_amount, status),
                    opener:profiles!disputes_opened_by_fkey (id, full_name)
                `)
                .in('status', ['open', 'under_review'])
                .order('created_at', { ascending: true });
            if (error) throw error;
            return data || [];
        },

        async resolve(disputeId, outcome, note) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to resolve a dispute.');
            if (!DISPUTE_OUTCOMES.includes(outcome)) throw new Error('Unknown dispute outcome.');

            const clean = String(note || '').trim();
            if (outcome !== 'withdrawn' && clean.length < 10) {
                throw new Error('Write a resolution note of at least 10 characters.');
            }

            const { data, error } = await client.rpc('resolve_dispute', {
                p_dispute_id: disputeId,
                p_outcome: outcome,
                p_note: clean || null
            });
            if (error) throw error;
            return data;
        }
    };

    const REPORT_STATUSES = ['open', 'reviewed', 'removed', 'dismissed'];

    const Reports = {
        async create({ jobId, reason, email = null } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            if (!jobId) throw new Error('A project is required.');

            const clean = String(reason || '').trim();
            if (clean.length < 10) throw new Error('Describe the problem in at least 10 characters.');
            if (clean.length > 2000) throw new Error('Keep the report under 2000 characters.');

            const address = String(email || '').trim();
            if (address && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
                throw new Error('That email address does not look right.');
            }

            const user = (await client.auth.getUser())?.data?.user;
            const { error } = await client.from('job_reports').insert({
                job_id: jobId,
                reporter_id: user ? user.id : null,
                reporter_email: address || null,
                reason: clean
            });
            if (error) throw error;
            return true;
        },

        /** Admin queue. The RLS policy returns rows only to an admin. */
        async list() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('job_reports')
                .select(`
                    *,
                    job:jobs!job_reports_job_id_fkey (id, title, status)
                `)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async setStatus(reportId, status) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            if (!REPORT_STATUSES.includes(status)) throw new Error('Unknown report status.');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in.');

            const { error } = await client.from('job_reports').update({
                status,
                reviewed_by: user.id,
                reviewed_at: new Date().toISOString()
            }).eq('id', reportId);
            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 5a. CONTRACT MILESTONES (MANUAL CHECKLIST)
    // ========================================================================
    // A written plan the client and the freelancer keep together. Nothing here
    // moves money: `delivered` means the freelancer says the work is ready and
    // `accepted` means the client checked it. The trigger in the schema decides
    // who may make which move; these helpers only shape the request.
    const MILESTONE_STATUSES = ['pending', 'delivered', 'accepted'];

    const Milestones = {
        async list(contractId) {
            const client = await getClient();
            if (!client || !contractId) return [];
            const { data, error } = await client
                .from('contract_milestones')
                .select('*')
                .eq('contract_id', contractId)
                .order('position', { ascending: true })
                .order('created_at', { ascending: true });

            if (error) throw error;
            return data || [];
        },

        async add({ contractId, title, amount = null, dueDate = null }) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to add a milestone.');
            if (!contractId) throw new Error('A contract is required.');

            const clean = String(title || '').trim();
            if (clean.length < 3) throw new Error('Give the milestone a title of at least 3 characters.');
            if (clean.length > 140) throw new Error('Keep the milestone title under 140 characters.');

            let value = null;
            if (amount !== null && amount !== undefined && String(amount).trim() !== '') {
                value = Number(amount);
                if (!Number.isFinite(value) || value < 0) {
                    throw new Error('A milestone amount must be zero or more.');
                }
            }

            const { count } = await client
                .from('contract_milestones')
                .select('id', { count: 'exact', head: true })
                .eq('contract_id', contractId);

            const { data, error } = await client
                .from('contract_milestones')
                .insert({
                    contract_id: contractId,
                    title: clean,
                    amount: value,
                    due_date: dueDate || null,
                    position: count || 0,
                    created_by: user.id
                })
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        async setStatus(milestoneId, status) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            if (!MILESTONE_STATUSES.includes(status)) {
                throw new Error('Unknown milestone status.');
            }
            const { data, error } = await client
                .from('contract_milestones')
                .update({ status })
                .eq('id', milestoneId)
                .select()
                .single();

            if (error) throw error;
            return data;
        },

        async remove(milestoneId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { error } = await client
                .from('contract_milestones')
                .delete()
                .eq('id', milestoneId);

            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 4a2. TRUST AND HOURLY WORK — VERIFICATION, TIMESHEETS
    // ========================================================================
    // Both are records with a trail, not money. Approving a verification is an
    // admin action that also flips profiles.is_verified; approving hours only
    // records that the client signed them off.
    const VERIFICATION_METHODS = ['video_call', 'business_documents', 'portfolio_review', 'client_reference'];

    const Verification = {
        async mine() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('verification_requests')
                .select('*')
                .eq('user_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async request({ method, reference = null, note = null }) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to request verification.');
            if (!VERIFICATION_METHODS.includes(method)) {
                throw new Error('Choose how you would like to be verified.');
            }

            const { data, error } = await client
                .from('verification_requests')
                .insert({
                    user_id: userId,
                    method,
                    reference: reference ? String(reference).trim().slice(0, 200) : null,
                    note: note ? String(note).trim().slice(0, 1000) : null
                })
                .select()
                .single();

            if (error) {
                if (/duplicate key|unique/i.test(error.message || '')) {
                    throw new Error('You already have a request open. We will review it shortly.');
                }
                throw error;
            }
            return data;
        },

        async cancel(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { error } = await client
                .from('verification_requests')
                .delete()
                .eq('id', id)
                .eq('status', 'pending');
            if (error) throw error;
            return true;
        },

        async listPending() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('verification_requests')
                .select('*, member:profiles!verification_requests_user_id_fkey ( id, full_name, role, is_verified, title )')
                .eq('status', 'pending')
                .order('created_at', { ascending: true });
            if (error) throw error;
            return data || [];
        },

        async decide(id, approve, note = null) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { error } = await client.rpc('decide_verification', {
                p_id: id,
                p_approve: !!approve,
                p_note: note || null
            });
            if (error) throw error;
            return true;
        }
    };

    const Timesheets = {
        async list(contractId) {
            const client = await getClient();
            if (!client || !contractId) return [];
            const { data, error } = await client
                .from('contract_timesheets')
                .select('*')
                .eq('contract_id', contractId)
                .order('work_date', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async log({ contractId, workDate, hours, note = null }) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to log hours.');
            if (!contractId) throw new Error('A contract is required.');

            const value = Number(hours);
            if (!Number.isFinite(value) || value <= 0 || value > 24) {
                throw new Error('Enter the hours worked, between 0.25 and 24.');
            }
            const day = String(workDate || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
                throw new Error('Choose the day you worked.');
            }

            const { data, error } = await client
                .from('contract_timesheets')
                .insert({
                    contract_id: contractId,
                    freelancer_id: userId,
                    work_date: day,
                    hours: value,
                    note: note ? String(note).trim().slice(0, 280) : null
                })
                .select()
                .single();

            if (error) {
                if (/duplicate key|unique/i.test(error.message || '')) {
                    throw new Error('There is already an entry for that day.');
                }
                throw error;
            }
            return data;
        },

        async decide(id, approve) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { data, error } = await client
                .from('contract_timesheets')
                .update({ status: approve ? 'approved' : 'rejected' })
                .eq('id', id)
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async remove(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { error } = await client
                .from('contract_timesheets')
                .delete()
                .eq('id', id);
            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 4b. DISCOVERY — SAVED JOBS, SAVED TALENT, INVITATIONS
    // ========================================================================
    // Shortlists are private: every query is scoped to the signed-in member,
    // and the RLS policies repeat that rule so a crafted request cannot read
    // another member's list.
    async function currentUserId(client) {
        const user = (await client.auth.getUser())?.data?.user;
        return user ? user.id : null;
    }

    const SavedJobs = {
        async ids() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('saved_jobs')
                .select('job_id')
                .eq('freelancer_id', userId);
            if (error) throw error;
            return (data || []).map((row) => row.job_id);
        },

        async list() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('saved_jobs')
                .select(`
                    created_at,
                    job:jobs (
                        id, title, description, category, job_type, required_skills,
                        budget_min, budget_max, hourly_rate_min, hourly_rate_max,
                        experience_level, estimated_duration, status, proposals_count,
                        created_at, client_id
                    )
                `)
                .eq('freelancer_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            const jobs = (data || []).filter((row) => row.job)
                .map((row) => Object.assign({}, row.job, { saved_at: row.created_at }));
            return attachClientProfiles(client, jobs);
        },

        async save(jobId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to save a job.');
            const { error } = await client
                .from('saved_jobs')
                .upsert({ freelancer_id: userId, job_id: jobId }, { onConflict: 'freelancer_id,job_id' });
            if (error) throw error;
            return true;
        },

        async remove(jobId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to change your saved jobs.');
            const { error } = await client
                .from('saved_jobs')
                .delete()
                .eq('freelancer_id', userId)
                .eq('job_id', jobId);
            if (error) throw error;
            return false;
        },

        async toggle(jobId) {
            const ids = await SavedJobs.ids();
            return ids.includes(jobId) ? SavedJobs.remove(jobId) : SavedJobs.save(jobId);
        }
    };

    // Saved searches. The filters are the same ones the jobs page applies; the
    // matching and the notification are done by a trigger on `jobs`, so a
    // browser that is closed still gets the alert.
    const JOB_ALERT_TYPES = ['fixed', 'hourly'];
    const JOB_ALERT_LEVELS = ['entry', 'intermediate', 'expert'];

    function normaliseJobAlert(input) {
        const name = String(input && input.name || '').trim();
        if (!name) throw new Error('Give this search a name.');
        if (name.length > 80) throw new Error('A saved search name can be at most 80 characters.');
        const searchText = String(input && input.search_text || '').trim();
        if (searchText.length > 120) throw new Error('Search text can be at most 120 characters.');
        const category = String(input && input.category || '').trim();
        if (category.length > 80) throw new Error('Category can be at most 80 characters.');
        const jobType = input && input.job_type && input.job_type !== 'all' ? String(input.job_type) : null;
        if (jobType && !JOB_ALERT_TYPES.includes(jobType)) throw new Error('Unknown job type.');
        const level = input && input.experience_level && input.experience_level !== 'all'
            ? String(input.experience_level) : null;
        if (level && !JOB_ALERT_LEVELS.includes(level)) throw new Error('Unknown experience level.');
        return {
            name,
            search_text: searchText || null,
            category: category && category !== 'all' ? category : null,
            job_type: jobType,
            experience_level: level
        };
    }

    const JobAlerts = {
        async list() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('job_alerts')
                .select('id, name, search_text, category, job_type, experience_level, is_active, created_at')
                .eq('user_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async create(input) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Sign in to save a search.');
            const row = Object.assign({ user_id: userId }, normaliseJobAlert(input));
            const { data, error } = await client.from('job_alerts').insert(row).select().single();
            if (error) throw error;
            return data;
        },

        async setActive(id, isActive) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Sign in to change your saved searches.');
            const { data, error } = await client
                .from('job_alerts')
                .update({ is_active: !!isActive, updated_at: new Date().toISOString() })
                .eq('id', id)
                .eq('user_id', userId)
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async remove(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Sign in to change your saved searches.');
            const { error } = await client
                .from('job_alerts')
                .delete()
                .eq('id', id)
                .eq('user_id', userId);
            if (error) throw error;
            return true;
        }
    };

    const SavedTalent = {
        async ids() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('saved_talent')
                .select('freelancer_id')
                .eq('client_id', userId);
            if (error) throw error;
            return (data || []).map((row) => row.freelancer_id);
        },

        async list() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('saved_talent')
                .select('freelancer_id, created_at')
                .eq('client_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;

            const rows = data || [];
            if (!rows.length) return [];
            const ids = rows.map((row) => row.freelancer_id);
            const { data: profiles, error: profileError } = await client
                .from('public_profiles')
                .select('*')
                .in('id', ids);
            if (profileError) throw profileError;

            const byId = new Map((profiles || []).map((p) => [p.id, p]));
            return rows.map((row) => byId.get(row.freelancer_id)).filter(Boolean);
        },

        async save(freelancerId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to save talent.');
            if (userId === freelancerId) throw new Error('You cannot save your own profile.');
            const { error } = await client
                .from('saved_talent')
                .upsert({ client_id: userId, freelancer_id: freelancerId }, { onConflict: 'client_id,freelancer_id' });
            if (error) throw error;
            return true;
        },

        async remove(freelancerId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to change your saved talent.');
            const { error } = await client
                .from('saved_talent')
                .delete()
                .eq('client_id', userId)
                .eq('freelancer_id', freelancerId);
            if (error) throw error;
            return false;
        },

        async toggle(freelancerId) {
            const ids = await SavedTalent.ids();
            return ids.includes(freelancerId) ? SavedTalent.remove(freelancerId) : SavedTalent.save(freelancerId);
        }
    };

    const Invitations = {
        async send(jobId, freelancerId, message = '') {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in as a client to invite a freelancer.');
            if (userId === freelancerId) throw new Error('You cannot invite yourself.');

            const { data, error } = await client
                .from('invitations')
                .insert({
                    job_id: jobId,
                    client_id: userId,
                    freelancer_id: freelancerId,
                    message: String(message || '').trim().slice(0, 1000) || null
                })
                .select()
                .single();

            if (error) {
                if (error.code === '23505') throw new Error('You have already invited this freelancer to that project.');
                throw error;
            }
            return data;
        },

        async listReceived() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('invitations')
                .select(`
                    id, job_id, client_id, message, status, responded_at, created_at,
                    job:jobs ( id, title, category, job_type, budget_min, budget_max, status ),
                    client:profiles!invitations_client_id_fkey ( id, full_name, avatar_url, is_verified )
                `)
                .eq('freelancer_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async listSent() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('invitations')
                .select(`
                    id, job_id, freelancer_id, message, status, responded_at, created_at,
                    job:jobs ( id, title, category, status ),
                    freelancer:profiles!invitations_freelancer_id_fkey ( id, full_name, avatar_url, title, is_verified )
                `)
                .eq('client_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async retryScan(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in before retrying a file scan.');

            const { data: record, error: readError } = await client
                .from('file_transfers')
                .select('id,uploaded_by,storage_provider,scan_status')
                .eq('id', id)
                .maybeSingle();
            if (readError) throw readError;
            if (!record) throw new Error('File record not found or you do not have access.');
            if (record.uploaded_by !== user.id) throw new Error('Only the original uploader may retry this scan.');
            if (record.scan_status !== 'pending') {
                throw new Error('Only pending files can be retried.');
            }

            if (record.storage_provider === 'r2') {
                if (String(window.GAHONSH_CONFIG?.R2_SCAN_QUEUE_READY || '') !== 'true') {
                    throw new Error('R2 antivirus queue is not active yet. The file remains quarantined.');
                }
                const queued = await Files.r2Request(client, '/v1/uploads/retry-scan', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fileTransferId: id })
                });
                return { ...record, scan_status: 'pending', scan_engine: null,
                    scan_detail: queued.detail || null, scan_queue_accepted: true };
            }
            if (record.storage_provider !== 'supabase') {
                throw new Error('This storage provider does not support a manual scan retry.');
            }

            const { data: verdict, error: scanError } = await client.functions.invoke(
                'scan-file-transfer',
                { body: { fileTransferId: id } }
            );
            if (scanError || !verdict || !['clean', 'infected', 'suspicious'].includes(verdict.status)) {
                throw new Error((verdict && verdict.detail) || (scanError && scanError.message) ||
                    'The scanner did not return a final verdict. The file remains quarantined.');
            }
            return {
                ...record,
                scan_status: verdict.status,
                scan_engine: verdict.engine,
                scan_detail: verdict.detail || null
            };
        },

        async listForJob(jobId) {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('invitations')
                .select('id, freelancer_id, status, created_at, freelancer:profiles!invitations_freelancer_id_fkey ( id, full_name, avatar_url, title )')
                .eq('job_id', jobId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async respond(invitationId, status) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to answer an invitation.');
            if (!['accepted', 'declined'].includes(status)) {
                throw new Error('An invitation can only be accepted or declined.');
            }
            const { data, error } = await client
                .from('invitations')
                .update({ status })
                .eq('id', invitationId)
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async withdraw(invitationId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to withdraw an invitation.');
            const { data, error } = await client
                .from('invitations')
                .update({ status: 'withdrawn' })
                .eq('id', invitationId)
                .eq('client_id', userId)
                .select()
                .single();
            if (error) throw error;
            return data;
        }
    };

    // ========================================================================
    // 4c. PROJECT CATALOG — FIXED-PRICE SERVICE PACKAGES
    // ========================================================================
    // Package listing and request are free for clients. Current published terms
    // are 0% client platform fee and 2% freelancer fee on an agreed contract.
    // A catalog request creates a project brief and invitation; it is not a payment.
    const CATALOG_TIERS = ['basic', 'standard', 'premium'];

    function sanitizePackage(pkg) {
        const source = pkg && typeof pkg === 'object' ? pkg : {};
        const title = String(source.title || '').trim();
        const description = String(source.description || '').trim();
        const deliverables = String(source.deliverables || '').trim();
        const exclusions = String(source.exclusions || '').trim();
        const clientRequirements = String(source.client_requirements || '').trim();
        const category = String(source.category || '').trim();
        const tier = String(source.tier || 'basic').trim().toLowerCase();
        const price = Number(source.price);
        const deliveryDays = Number(source.delivery_days);
        const revisions = source.revisions === undefined || source.revisions === '' ? 1 : Number(source.revisions);

        if (title.length < 5 || title.length > 120) {
            throw new Error('Give the package a title of 5 to 120 characters.');
        }
        if (description.length < 20) {
            throw new Error('Describe the package in at least 20 characters.');
        }
        if (deliverables.length < 20 || deliverables.length > 3000) {
            throw new Error('List the included deliverables in 20 to 3,000 characters.');
        }
        if (exclusions.length > 2000) {
            throw new Error('Keep exclusions within 2,000 characters.');
        }
        if (clientRequirements.length > 2000) {
            throw new Error('Keep client requirements within 2,000 characters.');
        }
        if (!category) throw new Error('Choose a category for the package.');
        if (!CATALOG_TIERS.includes(tier)) {
            throw new Error('Tier must be basic, standard or premium.');
        }
        if (!Number.isFinite(price) || price <= 0) {
            throw new Error('Price must be greater than zero.');
        }
        if (!Number.isFinite(deliveryDays) || deliveryDays < 1 || deliveryDays > 180) {
            throw new Error('Delivery time must be between 1 and 180 days.');
        }
        if (!Number.isFinite(revisions) || revisions < 0 || revisions > 50) {
            throw new Error('Revisions must be between 0 and 50.');
        }

        return {
            title: title.slice(0, 120),
            description: description.slice(0, 4000),
            deliverables: deliverables.slice(0, 3000),
            exclusions: exclusions ? exclusions.slice(0, 2000) : null,
            client_requirements: clientRequirements ? clientRequirements.slice(0, 2000) : null,
            category: category.slice(0, 60),
            tier,
            price: Math.round(price * 100) / 100,
            delivery_days: Math.round(deliveryDays),
            revisions: Math.round(revisions),
            skills: Array.isArray(source.skills)
                ? source.skills.map((s) => String(s || '').trim().slice(0, 40)).filter(Boolean).slice(0, 20)
                : []
        };
    }

    async function attachPackageOwners(client, packages) {
        const ids = Array.from(new Set((packages || []).map((p) => p.freelancer_id)));
        if (!ids.length) return packages || [];
        const { data: profiles, error } = await client
            .from('public_profiles')
            .select('id, full_name, avatar_url, title, location, hourly_rate, is_verified, availability, skills')
            .in('id', ids);
        if (error) throw error;
        const byId = new Map((profiles || []).map((p) => [p.id, p]));
        return packages.map((pkg) => Object.assign({}, pkg, { freelancer: byId.get(pkg.freelancer_id) || null }));
    }

    const Catalog = {
        async list(filters = {}) {
            const client = await getClient();
            if (!client) return [];

            let query = client
                .from('service_packages')
                .select('*')
                .eq('is_active', true);

            if (filters.category && filters.category !== 'all') {
                query = query.eq('category', filters.category);
            }
            if (filters.tier && filters.tier !== 'all') {
                query = query.eq('tier', filters.tier);
            }
            if (filters.maxPrice) {
                query = query.lte('price', Number(filters.maxPrice));
            }
            const search = sanitizeSearchTerm(filters.search);
            if (search) {
                query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
            }

            const sort = {
                price_low: { column: 'price', ascending: true },
                price_high: { column: 'price', ascending: false },
                newest: { column: 'created_at', ascending: false }
            }[filters.sort] || { column: 'created_at', ascending: false };

            const { data, error } = await query.order(sort.column, { ascending: sort.ascending });
            if (error) throw error;
            return attachPackageOwners(client, data || []);
        },

        async getById(packageId) {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client
                .from('service_packages')
                .select('*')
                .eq('id', packageId)
                .maybeSingle();
            if (error) throw error;
            if (!data) return null;
            const [withOwner] = await attachPackageOwners(client, [data]);
            return withOwner;
        },

        async listMine() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('service_packages')
                .select('*')
                .eq('freelancer_id', userId)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async create(pkg) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to publish a package.');

            const me = await Profiles.getMyProfile();
            if (!me || (me.role !== 'freelancer' && me.role !== 'admin')) {
                throw new Error('Only a freelancer can publish a catalog package.');
            }

            const payload = Object.assign({ freelancer_id: userId }, sanitizePackage(pkg));
            const { data, error } = await client
                .from('service_packages')
                .insert(payload)
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async update(packageId, patch) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to edit a package.');

            const payload = {};
            if (patch && typeof patch === 'object') {
                if ('is_active' in patch) payload.is_active = !!patch.is_active;
                const editable = ['title', 'description', 'deliverables', 'exclusions', 'client_requirements', 'category', 'tier', 'price', 'delivery_days', 'revisions', 'skills'];
                if (editable.some((key) => key in patch)) {
                    const merged = sanitizePackage(Object.assign({}, patch));
                    for (const key of editable) payload[key] = merged[key];
                }
            }
            if (!Object.keys(payload).length) throw new Error('Nothing to update.');

            const { data, error } = await client
                .from('service_packages')
                .update(payload)
                .eq('id', packageId)
                .eq('freelancer_id', userId)
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async remove(packageId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to remove a package.');
            const { error } = await client
                .from('service_packages')
                .delete()
                .eq('id', packageId)
                .eq('freelancer_id', userId);
            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 4d. NOTIFICATIONS (IN-APP ONLY)
    // ========================================================================
    // Rows are written by database triggers; the browser only reads them and
    // marks its own as read, so there is no client-side insert path at all.
    const Notifications = {
        async list(limit = 40) {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const { data, error } = await client
                .from('notifications')
                .select('*')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(Math.max(1, Math.min(200, Number(limit) || 40)));
            if (error) throw error;
            return data || [];
        },

        async unreadCount() {
            const client = await getClient();
            if (!client) return 0;
            const userId = await currentUserId(client);
            if (!userId) return 0;
            const { count, error } = await client
                .from('notifications')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', userId)
                .eq('is_read', false);
            if (error) throw error;
            return count || 0;
        },

        async markRead(notificationId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in.');
            const { error } = await client
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notificationId)
                .eq('user_id', userId);
            if (error) throw error;
            return true;
        },

        async markAllRead() {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in.');
            const { error } = await client
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', userId)
                .eq('is_read', false);
            if (error) throw error;
            return true;
        },

        async remove(notificationId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in.');
            const { error } = await client
                .from('notifications')
                .delete()
                .eq('id', notificationId)
                .eq('user_id', userId);
            if (error) throw error;
            return true;
        },

        async clear() {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in.');
            const { error } = await client
                .from('notifications')
                .delete()
                .eq('user_id', userId);
            if (error) throw error;
            return true;
        }
    };

    // ========================================================================
    // 5ab. CONTRACT MESSAGES
    // ========================================================================
    // The recipient is derived from the contract, never taken from the caller,
    // so a message cannot be addressed to a stranger. The schema policy
    // re-checks that the sender is one of the two contract parties.
    const Messages = {
        async startConversation(jobId, otherUserId, firstMessage = '') {
            const client = await getClient();
            if (!client) throw new Error('The marketplace is not configured yet.');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to start a private chat.');
            if (!jobId || !otherUserId) throw new Error('Choose a project and the other participant.');

            const { data: job, error: jobError } = await client
                .from('jobs')
                .select('id, client_id, title, status')
                .eq('id', jobId)
                .maybeSingle();
            if (jobError) throw jobError;
            if (!job) throw new Error('This project could not be found.');

            const { data: profile, error: profileError } = await client
                .from('profiles')
                .select('id, role')
                .eq('id', userId)
                .maybeSingle();
            if (profileError) throw profileError;

            let clientId;
            let freelancerId;
            if (profile?.role === 'client') {
                clientId = userId;
                freelancerId = otherUserId;
                if (job.client_id !== userId) throw new Error('You can only start a chat for your own project.');
            } else if (profile?.role === 'freelancer') {
                clientId = job.client_id;
                freelancerId = userId;
                if (otherUserId !== clientId) throw new Error('The selected client does not own this project.');
            } else {
                throw new Error('Only a client or freelancer can start a project conversation.');
            }

            if (!['open', 'in_progress'].includes(job.status)) {
                const { data: linkedContracts, error: linkedContractError } = await client
                    .from('contracts')
                    .select('id')
                    .eq('job_id', job.id)
                    .eq('client_id', clientId)
                    .eq('freelancer_id', freelancerId)
                    .limit(1);
                if (linkedContractError) throw linkedContractError;
                if (!linkedContracts?.length) {
                    throw new Error('This project is closed. Only its existing contract parties can continue the conversation.');
                }
            }

            const payload = {
                job_id: job.id,
                client_id: clientId,
                freelancer_id: freelancerId
            };
            let conversation;
            const { data: created, error: createError } = await client
                .from('conversations')
                .insert(payload)
                .select('*')
                .single();
            if (!createError) {
                conversation = created;
            } else if (createError.code === '23505') {
                const { data: existing, error: existingError } = await client
                    .from('conversations')
                    .select('*')
                    .eq('job_id', job.id)
                    .eq('client_id', clientId)
                    .eq('freelancer_id', freelancerId)
                    .maybeSingle();
                if (existingError) throw existingError;
                if (!existing) throw createError;
                conversation = existing;
            } else {
                throw createError;
            }

            const opening = String(firstMessage || '').trim();
            if (opening) await this.sendToConversation(conversation.id, opening);
            return conversation;
        },

        async listConversations() {
            const client = await getClient();
            if (!client) return [];
            const userId = await currentUserId(client);
            if (!userId) return [];
            const [conversationResult, contractResult] = await Promise.all([
                client.from('conversations')
                    .select('id, job_id, client_id, freelancer_id, status, last_message_at, last_message_preview, created_at')
                    .order('last_message_at', { ascending: false }).limit(100),
                client.from('contracts')
                    .select('id, job_id, client_id, freelancer_id, created_at')
                    .or('client_id.eq.' + userId + ',freelancer_id.eq.' + userId)
                    .order('created_at', { ascending: false }).limit(100)
            ]);
            if (conversationResult.error) throw conversationResult.error;
            if (contractResult.error) throw contractResult.error;
            const conversations = conversationResult.data || [];
            const contracts = contractResult.data || [];
            const existingPairs = new Set(conversations.map((row) =>
                [row.job_id, row.client_id, row.freelancer_id].join(':')));
            const legacyContracts = contracts.filter((row) =>
                !existingPairs.has([row.job_id, row.client_id, row.freelancer_id].join(':')));
            const legacyIds = legacyContracts.map((row) => row.id);
            let legacyMessages = [];
            if (legacyIds.length) {
                const { data, error } = await client.from('messages')
                    .select('id, contract_id, sender_id, recipient_id, body, read_at, created_at')
                    .in('contract_id', legacyIds)
                    .order('created_at', { ascending: false }).limit(500);
                if (error) throw error;
                legacyMessages = data || [];
            }
            const latestLegacy = new Map();
            legacyMessages.forEach((row) => {
                if (!latestLegacy.has(row.contract_id)) latestLegacy.set(row.contract_id, row);
            });
            const activeLegacyContracts = legacyContracts.filter((row) => latestLegacy.has(row.id));
            const combined = conversations.concat(activeLegacyContracts.map((row) => {
                const last = latestLegacy.get(row.id);
                return {
                    id: 'contract:' + row.id,
                    contract_id: row.id,
                    is_legacy: true,
                    job_id: row.job_id,
                    client_id: row.client_id,
                    freelancer_id: row.freelancer_id,
                    status: 'active',
                    last_message_at: last.created_at,
                    last_message_preview: last.body,
                    created_at: row.created_at
                };
            }));
            if (!combined.length) return [];

            const otherIds = [...new Set(combined.map((row) =>
                row.client_id === userId ? row.freelancer_id : row.client_id
            ))];
            const jobIds = [...new Set(combined.map((row) => row.job_id))];
            const conversationIds = conversations.map((row) => row.id);
            const [peopleResult, jobsResult, unreadConversationResult] = await Promise.all([
                client.from('public_profiles').select('id, full_name, avatar_url, title, role').in('id', otherIds),
                client.from('jobs').select('id, title').in('id', jobIds),
                conversationIds.length
                    ? client.from('messages').select('id, conversation_id').eq('recipient_id', userId)
                        .is('read_at', null).in('conversation_id', conversationIds).limit(1000)
                    : Promise.resolve({ data: [], error: null })
            ]);
            if (peopleResult.error) throw peopleResult.error;
            if (jobsResult.error) throw jobsResult.error;
            if (unreadConversationResult.error) throw unreadConversationResult.error;
            const people = new Map((peopleResult.data || []).map((row) => [row.id, row]));
            const jobs = new Map((jobsResult.data || []).map((row) => [row.id, row]));
            const unread = new Map();
            (unreadConversationResult.data || []).forEach((row) => {
                unread.set(row.conversation_id, (unread.get(row.conversation_id) || 0) + 1);
            });
            legacyMessages.forEach((row) => {
                if (row.recipient_id === userId && !row.read_at) {
                    unread.set('contract:' + row.contract_id, (unread.get('contract:' + row.contract_id) || 0) + 1);
                }
            });
            return combined.map((row) => {
                const otherId = row.client_id === userId ? row.freelancer_id : row.client_id;
                return Object.assign({}, row, {
                    other_user: people.get(otherId) || { id: otherId, full_name: 'Marketplace member' },
                    job: jobs.get(row.job_id) || { id: row.job_id, title: 'Project discussion' },
                    unread_count: unread.get(row.id) || 0
                });
            }).sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));
        },

        async getConversation(conversationId) {
            const client = await getClient();
            if (!client || !conversationId) return null;
            const { data, error } = await client
                .from('conversations')
                .select('id, job_id, client_id, freelancer_id, status, last_message_at, last_message_preview, created_at')
                .eq('id', conversationId)
                .maybeSingle();
            if (error) throw error;
            if (!data) return null;
            const userId = await currentUserId(client);
            const otherId = data.client_id === userId ? data.freelancer_id : data.client_id;
            const [person, job] = await Promise.all([
                client.from('public_profiles').select('id, full_name, avatar_url, title, role').eq('id', otherId).maybeSingle(),
                client.from('jobs').select('id, title').eq('id', data.job_id).maybeSingle()
            ]);
            if (person.error) throw person.error;
            if (job.error) throw job.error;
            return Object.assign({}, data, {
                other_user: person.data || { id: otherId, full_name: 'Marketplace member' },
                job: job.data || { id: data.job_id, title: 'Project discussion' }
            });
        },

        async getConversationForContract(contractId) {
            const client = await getClient();
            if (!client || !contractId) return null;
            const { data: contract, error: contractError } = await client
                .from('contracts')
                .select('id, job_id, client_id, freelancer_id')
                .eq('id', contractId)
                .maybeSingle();
            if (contractError) throw contractError;
            if (!contract) return null;
            const { data, error } = await client
                .from('conversations')
                .select('id')
                .eq('job_id', contract.job_id)
                .eq('client_id', contract.client_id)
                .eq('freelancer_id', contract.freelancer_id)
                .maybeSingle();
            if (error && !['PGRST205', '42P01'].includes(error.code)) throw error;
            return data || null;
        },

        async listForConversation(conversationId) {
            const client = await getClient();
            if (!client || !conversationId) return [];
            const conversation = await this.getConversation(conversationId);
            if (!conversation) return [];
            const { data, error } = await client.from('messages')
                .select('*').eq('conversation_id', conversationId)
                .order('created_at', { ascending: true }).limit(500);
            if (error) throw error;
            const { data: contracts, error: contractError } = await client.from('contracts')
                .select('id').eq('job_id', conversation.job_id)
                .eq('client_id', conversation.client_id)
                .eq('freelancer_id', conversation.freelancer_id).limit(1);
            if (contractError) throw contractError;
            let legacyRows = [];
            if (contracts?.[0]?.id) {
                const legacy = await client.from('messages').select('*')
                    .eq('contract_id', contracts[0].id).is('conversation_id', null)
                    .order('created_at', { ascending: true }).limit(500);
                if (legacy.error) throw legacy.error;
                legacyRows = legacy.data || [];
            }
            await this.markConversationRead(conversationId);
            const rows = new Map();
            [...(data || []), ...legacyRows].forEach((row) => rows.set(row.id, row));
            return [...rows.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        },

        async markConversationRead(conversationId) {
            const client = await getClient();
            if (!client || !conversationId) return false;
            const userId = await currentUserId(client);
            if (!userId) return false;
            const { error } = await client
                .from('messages')
                .update({ read_at: new Date().toISOString() })
                .eq('conversation_id', conversationId)
                .eq('recipient_id', userId)
                .is('read_at', null);
            if (error && !['42703', 'PGRST204'].includes(error.code)) throw error;
            const conversation = await this.getConversation(conversationId);
            if (conversation) {
                const { data: contracts } = await client.from('contracts').select('id')
                    .eq('job_id', conversation.job_id).eq('client_id', conversation.client_id)
                    .eq('freelancer_id', conversation.freelancer_id).limit(1);
                if (contracts?.[0]?.id) {
                    const { error: legacyError } = await client.from('messages')
                        .update({ read_at: new Date().toISOString() })
                        .eq('contract_id', contracts[0].id).is('conversation_id', null)
                        .eq('recipient_id', userId).is('read_at', null);
                    if (legacyError && !['42703', 'PGRST204'].includes(legacyError.code)) throw legacyError;
                }
            }
            return !error;
        },

        async list(contractId) {
            const client = await getClient();
            if (!client || !contractId) return [];
            const { data: legacyRows, error } = await client
                .from('messages')
                .select('*')
                .eq('contract_id', contractId)
                .order('created_at', { ascending: true })
                .limit(500);
            if (error) throw error;
            let conversationRows = [];
            try {
                const conversation = await this.getConversationForContract(contractId);
                if (conversation?.id) conversationRows = await this.listForConversation(conversation.id);
            } catch (err) {
                if (!['PGRST205', '42P01'].includes(err?.code)) throw err;
            }
            const rows = new Map();
            [...(legacyRows || []), ...conversationRows].forEach((row) => rows.set(row.id, row));
            const userId = await currentUserId(client);
            if (userId) {
                const unreadIds = (legacyRows || []).filter((row) => row.recipient_id === userId && !row.read_at).map((row) => row.id);
                if (unreadIds.length) {
                    const { error: readError } = await client.from('messages')
                        .update({ read_at: new Date().toISOString() })
                        .in('id', unreadIds)
                        .eq('recipient_id', userId);
                    if (readError && !['42703', 'PGRST204'].includes(readError.code)) throw readError;
                }
            }
            return [...rows.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        },

        async sendToConversation(conversationId, body) {
            const client = await getClient();
            if (!client) throw new Error('The marketplace is not configured yet.');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to send a message.');
            const text = String(body || '').trim();
            if (!text) throw new Error('Write a message first.');
            if (text.length > 2000) throw new Error('Keep the message under 2000 characters.');

            const { data: conversation, error: conversationError } = await client
                .from('conversations')
                .select('id, job_id, client_id, freelancer_id')
                .eq('id', conversationId)
                .maybeSingle();
            if (conversationError) throw conversationError;
            if (!conversation) throw new Error('This conversation could not be found.');
            const recipientId = conversation.client_id === userId
                ? conversation.freelancer_id
                : conversation.freelancer_id === userId ? conversation.client_id : null;
            if (!recipientId) throw new Error('You are not a participant in this conversation.');

            const { data: contracts, error: contractError } = await client.from('contracts')
                .select('id').eq('job_id', conversation.job_id)
                .eq('client_id', conversation.client_id)
                .eq('freelancer_id', conversation.freelancer_id).limit(1);
            if (contractError) throw contractError;
            const { data, error } = await client
                .from('messages')
                .insert({
                    conversation_id: conversationId,
                    contract_id: contracts?.[0]?.id || null,
                    sender_id: userId,
                    recipient_id: recipientId,
                    body: text
                })
                .select('*')
                .single();
            if (error) throw error;
            return data;
        },

        async send(contractId, body) {
            const client = await getClient();
            if (!client) throw new Error('The marketplace is not configured yet.');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to send a message.');
            if (!contractId) throw new Error('This contract could not be found.');

            const text = String(body || '').trim();
            if (!text) throw new Error('Write a message first.');
            if (text.length > 2000) throw new Error('Keep the message under 2000 characters.');
            try {
                const conversation = await this.getConversationForContract(contractId);
                if (conversation?.id) return await this.sendToConversation(conversation.id, text);
            } catch (err) {
                if (!['PGRST205', '42P01'].includes(err?.code)) throw err;
            }

            const { data: contract, error: contractError } = await client
                .from('contracts')
                .select('id, client_id, freelancer_id')
                .eq('id', contractId)
                .maybeSingle();
            if (contractError) throw contractError;
            if (!contract) throw new Error('This contract could not be found.');
            if (contract.client_id !== userId && contract.freelancer_id !== userId) {
                throw new Error('Only the two contract parties can send messages.');
            }
            const recipientId = contract.client_id === userId ? contract.freelancer_id : contract.client_id;
            const { data, error } = await client
                .from('messages')
                .insert({ contract_id: contractId, sender_id: userId, recipient_id: recipientId, body: text })
                .select('*')
                .single();
            if (error) throw error;
            return data;
        },

        async subscribeInbox(onUpdate) {
            const client = await getClient();
            const userId = client ? await currentUserId(client) : null;
            if (!client || !userId || typeof client.channel !== 'function') return null;
            const channel = client.channel('marketplace-inbox:' + userId)
                .on('postgres_changes', {
                    event: '*', schema: 'public', table: 'conversations'
                }, () => onUpdate && onUpdate())
                .on('postgres_changes', {
                    event: 'INSERT', schema: 'public', table: 'messages'
                }, () => onUpdate && onUpdate())
                .subscribe();
            return {
                unsubscribe: async () => { await client.removeChannel(channel); }
            };
        },

        async subscribe(conversationId, { onMessage, onPresence, onTyping, onStatus } = {}) {
            const client = await getClient();
            const userId = client ? await currentUserId(client) : null;
            if (!client || !userId || !conversationId || typeof client.channel !== 'function') return null;
            const legacyContractId = String(conversationId).startsWith('contract:')
                ? String(conversationId).slice('contract:'.length) : null;
            const messageFilter = legacyContractId
                ? 'contract_id=eq.' + legacyContractId
                : 'conversation_id=eq.' + conversationId;
            const messageChannel = client.channel('messages:' + conversationId)
                .on('postgres_changes', {
                    event: '*',
                    schema: 'public',
                    table: 'messages',
                    filter: messageFilter
                }, (payload) => onMessage && onMessage(payload.new))
                .subscribe((status, error) => onStatus && onStatus(status, error));

            if (legacyContractId) {
                return {
                    sendTyping: async () => {},
                    unsubscribe: async () => { await client.removeChannel(messageChannel); }
                };
            }

            const presenceChannel = client.channel('conversation-presence:' + conversationId, {
                config: { private: true, presence: { key: userId } }
            })
                .on('presence', { event: 'sync' }, () => {
                    if (onPresence) onPresence(presenceChannel.presenceState());
                })
                .on('broadcast', { event: 'typing' }, (payload) => {
                    if (onTyping) onTyping(payload.payload || payload);
                })
                .subscribe(async (status, error) => {
                    if (status === 'SUBSCRIBED') {
                        try {
                            await presenceChannel.track({ user_id: userId, online_at: new Date().toISOString() });
                        } catch (trackError) {
                            if (onStatus) onStatus('PRESENCE_ERROR', trackError);
                        }
                    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                        if (onStatus) onStatus('PRESENCE_ERROR', error);
                    }
                });

            return {
                sendTyping: async (typing) => {
                    try {
                        await presenceChannel.send({
                            type: 'broadcast',
                            event: 'typing',
                            payload: { user_id: userId, typing: !!typing }
                        });
                    } catch (err) {
                        if (onStatus) onStatus('PRESENCE_ERROR', err);
                    }
                },
                unsubscribe: async () => {
                    await Promise.all([
                        client.removeChannel(messageChannel),
                        client.removeChannel(presenceChannel)
                    ]);
                }
            };
        }
    };

    // ========================================================================
    // 5aa. REVIEWS (ONE PER PARTY, AFTER THE CONTRACT IS COMPLETED)
    // ========================================================================
    // The reviewee is never taken from the caller: it is the other party of
    // the contract, read from the contract row itself. The schema policy
    // re-checks that, so a crafted request cannot rate a stranger.
    const Reviews = {
        async getForContract(contractId) {
            const client = await getClient();
            if (!client || !contractId) return [];
            const { data, error } = await client
                .from('reviews')
                .select('*')
                .eq('contract_id', contractId)
                .order('created_at', { ascending: false });

            if (error) throw error;
            return data || [];
        },

        async create({ contractId, rating, comment = '' }) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to leave a review.');
            if (!contractId) throw new Error('A completed contract is required.');

            const value = Number(rating);
            if (!Number.isInteger(value) || value < 1 || value > 5) {
                throw new Error('Choose a star rating from 1 to 5.');
            }

            const { data: contract, error: contractError } = await client
                .from('contracts')
                .select('id, client_id, freelancer_id, job_id, status')
                .eq('id', contractId)
                .maybeSingle();

            if (contractError) throw contractError;
            if (!contract) throw new Error('This contract could not be found.');
            if (contract.status !== 'completed') {
                throw new Error('You can review a contract once the client marks it complete.');
            }

            let revieweeId = null;
            if (contract.client_id === user.id) revieweeId = contract.freelancer_id;
            else if (contract.freelancer_id === user.id) revieweeId = contract.client_id;
            if (!revieweeId) throw new Error('Only the two parties of this contract can review it.');

            const { data, error } = await client
                .from('reviews')
                .insert({
                    contract_id: contractId,
                    job_id: contract.job_id,
                    reviewer_id: user.id,
                    reviewee_id: revieweeId,
                    rating: value,
                    comment: String(comment || '').trim().slice(0, 1000) || null
                })
                .select()
                .single();

            if (error) {
                if (error.code === '23505') throw new Error('You have already reviewed this contract.');
                throw error;
            }
            return data;
        }
    };

    // ========================================================================
    // 5b. RECORDS SERVICE (PUBLIC SUMMARIES + PRIVATE OWN RECORD)
    // ========================================================================
    // These are read-only RPCs. The public worker/client summaries never return
    // earnings, budgets, email, phone or the other party's identity; only the
    // signed-in owner receives their private earnings and hire history.
    const Records = {
        async getWorkerRecord(workerId) {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client.rpc('get_worker_record', {
                p_worker_id: workerId
            });
            if (error) throw error;
            return data;
        },

        async getClientRecord(clientId) {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client.rpc('get_client_record', {
                p_client_id: clientId
            });
            if (error) throw error;
            return data;
        },

        async getMyRecord() {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to view your record.');
            const { data, error } = await client.rpc('get_my_record');
            if (error) throw error;
            return data;
        }
    };

    // ========================================================================
    // 6. FILES SERVICE (SUPABASE STORAGE + file_transfers METADATA)
    // ========================================================================
    // Files are stored in the private `job-attachments` bucket under a
    // per-project folder, and their metadata lives in `public.file_transfers`
    // (RLS restricts both to the client, the hired freelancer and admins).
    // Bytes are streamed back to the browser with storage.download(), so a
    // signed-in participant can fetch a shared file without leaving the site.
    // Browsers often report `application/octet-stream` (or nothing) for Office
    // and text files. The storage bucket has a MIME allow-list, so derive the
    // correct type from the extension instead of letting a valid file fail.
    const FILE_MIME_BY_EXT = {
        pdf: 'application/pdf',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
        zip: 'application/zip',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        odt: 'application/vnd.oasis.opendocument.text',
        ods: 'application/vnd.oasis.opendocument.spreadsheet',
        odp: 'application/vnd.oasis.opendocument.presentation',
        doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
        txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values',
        json: 'application/json', xml: 'application/xml', log: 'text/plain',
        yml: 'text/yaml', yaml: 'text/yaml',
        ps1: 'text/plain', psm1: 'text/plain', sh: 'text/plain', bash: 'text/plain', zsh: 'text/plain',
        bat: 'text/plain', cmd: 'text/plain', vbs: 'text/plain', vbe: 'text/plain', jse: 'text/plain', wsf: 'text/plain', wsh: 'text/plain',
        mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac',
        mp4: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', webm: 'video/webm', mkv: 'video/x-matroska',
        psd: 'application/octet-stream', ai: 'application/octet-stream', eps: 'application/octet-stream',
        tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic',
        parquet: 'application/vnd.apache.parquet', feather: 'application/vnd.apache.arrow.file', avro: 'application/avro',
        ndjson: 'application/x-ndjson', sqlite: 'application/vnd.sqlite3'
    };

    const Files = {
        bucket() {
            return (window.GAHONSH_CONFIG && window.GAHONSH_CONFIG.STORAGE_BUCKET) || 'job-attachments';
        },

        safeName(name) {
            const base = String(name || 'file').split(/[\\/]/).pop().trim();
            return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
        },

        // Normalize legacy Windows ZIP MIME labels to the canonical type.
        // The bucket accepts both labels during cache transition, but new
        // uploads always send application/zip regardless of File.type.
        contentTypeFor(file) {
            const ext = Files.safeName(file && file.name).split('.').pop().toLowerCase();
            if (ext === 'zip') return 'application/zip';
            const reportedType = String(file && file.type || '').trim();
            return FILE_MIME_BY_EXT[ext] || 'application/octet-stream';
        },

        r2Endpoint() {
            return String(window.GAHONSH_CONFIG && window.GAHONSH_CONFIG.R2_FILE_TRANSFER_URL || '').replace(/\/+$/, '');
        },

        async r2Request(client, path, options = {}) {
            const endpoint = Files.r2Endpoint();
            if (!endpoint) throw new Error('Large-file transfer is not configured on this deployment.');
            const session = (await client.auth.getSession())?.data?.session;
            const token = session && session.access_token;
            if (!token) throw new Error('Your sign-in session expired. Please sign in again.');
            const headers = new Headers(options.headers || {});
            headers.set('Authorization', 'Bearer ' + token);
            const res = await fetch(endpoint + path, { ...options, headers });
            const raw = await res.text();
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
            if (!res.ok) { const error = new Error((data && (data.error || data.detail)) || ('File transfer failed (' + res.status + ').')); error.status = res.status; throw error; }
            return data;
        },

        async uploadToR2(client, { jobId, proposalId, scope, file, safeName, contentType }) {
            const fingerprint = [jobId, proposalId || '', scope, file.name, file.size, file.lastModified || 0].join('|');
            const storageKey = 'gahonsh:r2-upload:' + encodeURIComponent(fingerprint);
            const saveState = state => { try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (e) { /* upload still works without persistent resume */ } };
            const clearState = () => { try { localStorage.removeItem(storageKey); } catch (e) { /* storage may be blocked */ } };
            let state = null;
            try { state = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch (e) { state = null; }
            if (state && state.fileTransferId && state.uploadId && state.createdAt &&
                Date.now() - state.createdAt > 23 * 60 * 60 * 1000) {
                try {
                    await Files.r2Request(client, '/v1/uploads/cancel', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ fileTransferId: state.fileTransferId, uploadId: state.uploadId })
                    });
                } catch (cleanupError) { /* R2 lifecycle also aborts incomplete multipart uploads after 24 hours */ }
            }
            if (!state || !state.fileTransferId || !state.uploadId || !Array.isArray(state.parts) ||
                !state.createdAt || Date.now() - state.createdAt > 23 * 60 * 60 * 1000) {
                clearState();
                state = null;
            }

            let started;
            if (state) {
                let completedAlready = false;
                try {
                    started = await Files.r2Request(client, '/v1/uploads/resume', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            fileTransferId: state.fileTransferId, uploadId: state.uploadId,
                            fileName: safeName, fileSize: file.size
                        })
                    });
                    completedAlready = !!started.complete;
                } catch (resumeError) {
                    try {
                        await Files.r2Request(client, '/v1/uploads/cancel', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ fileTransferId: state.fileTransferId, uploadId: state.uploadId })
                        });
                    } catch (cleanupError) { /* expired multipart sessions are also cleared by R2 lifecycle */ }
                    clearState();
                    state = null;
                }
                if (completedAlready) {
                    clearState();
                    const { data, error } = await client.from('file_transfers').select('*').eq('id', started.fileTransferId).single();
                    if (error) throw error;
                    return data;
                }
            }
            if (!state) {
                started = await Files.r2Request(client, '/v1/uploads/start', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        jobId, proposalId, scope, fileName: safeName,
                        fileSize: file.size, contentType
                    })
                });
                state = {
                    fileTransferId: started.fileTransferId,
                    uploadId: started.uploadId,
                    parts: [],
                    createdAt: Date.now()
                };
                saveState(state);
            }

            const chunkSize = Number(started.partBytes) || (8 * 1024 * 1024);
            const completedParts = new Map(state.parts.map(part => [Number(part.partNumber), String(part.etag)]));
            try {
                let partNumber = 1;
                for (let offset = 0; offset < file.size; offset += chunkSize, partNumber += 1) {
                    if (completedParts.has(partNumber)) continue;
                    const chunk = file.slice(offset, Math.min(file.size, offset + chunkSize));
                    let uploaded = false;
                    let lastError = null;
                    for (let attempt = 1; attempt <= 3 && !uploaded; attempt += 1) {
                        try {
                            const part = await Files.r2Request(
                                client,
                                '/v1/uploads/part?id=' + encodeURIComponent(started.fileTransferId) +
                                    '&uploadId=' + encodeURIComponent(started.uploadId) +
                                    '&partNumber=' + partNumber,
                                { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: chunk }
                            );
                            completedParts.set(partNumber, part.etag);
                            state.parts = Array.from(completedParts, ([number, etag]) => ({ partNumber: number, etag }))
                                .sort((a, b) => a.partNumber - b.partNumber);
                            saveState(state);
                            uploaded = true;
                        } catch (err) {
                            lastError = err;
                            if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 700));
                        }
                    }
                    if (!uploaded) throw lastError || new Error('Upload part failed.');
                }
                const parts = Array.from(completedParts, ([partNumber, etag]) => ({ partNumber, etag }))
                    .sort((a, b) => a.partNumber - b.partNumber);
                const verdict = await Files.r2Request(client, '/v1/uploads/complete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fileTransferId: started.fileTransferId, uploadId: started.uploadId, parts })
                });
                clearState();
                if (!verdict || !['clean', 'pending'].includes(verdict.status)) {
                    throw new Error((verdict && verdict.detail) || 'The server-side structural safety check did not pass. The file remains quarantined.');
                }
                const { data, error } = await client.from('file_transfers').select('*').eq('id', started.fileTransferId).single();
                if (error) throw error;
                return data;
            } catch (err) {
                if (err && [409, 413, 415, 422].includes(err.status)) {
                    try {
                        await Files.r2Request(client, '/v1/uploads/cancel', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ fileTransferId: started.fileTransferId, uploadId: started.uploadId })
                        });
                    } catch (cleanupError) { /* best effort */ }
                    clearState();
                }
                if (!(err && [409, 413, 415, 422].includes(err.status)) && state.parts.length) {
                    err.message += ' Upload progress is saved; select the same file again to resume.';
                }
                throw err;
            }
        },

        async upload({ jobId, proposalId = null, scope = 'job', file }) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const user = (await client.auth.getUser())?.data?.user;
            if (!user) throw new Error('Please sign in to upload files.');
            if (!jobId) throw new Error('A project is required before a file can be attached.');
            if (!file) throw new Error('No file was selected.');

            const safeName = Files.safeName(file.name);
            const contentType = Files.contentTypeFor(file);
            if (Files.r2Endpoint()) {
                return Files.uploadToR2(client, { jobId, proposalId, scope, file, safeName, contentType });
            }
            if (file.size > 25 * 1024 * 1024) {
                throw new Error('This deployment still uses the 25 MB Supabase Storage bucket. The R2 large-file service is not connected yet.');
            }
            const unique = (window.crypto && window.crypto.randomUUID)
                ? window.crypto.randomUUID()
                : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
            const path = `${jobId}/${unique}-${safeName}`;

            const { error: uploadError } = await client.storage
                .from(Files.bucket())
                .upload(path, file, { cacheControl: '3600', upsert: false, contentType: contentType });
            if (uploadError) throw uploadError;

            const payload = {
                job_id: jobId,
                proposal_id: proposalId,
                uploaded_by: user.id,
                file_name: safeName,
                storage_path: path,
                file_type: contentType,
                file_size_bytes: file.size || 0,
                scope: scope === 'proposal' ? 'proposal' : 'job',
                storage_provider: 'supabase',
                // The insert policy requires scan_engine IS NULL so only the scanner can
                // write a verdict, and the scanner only claims rows where it is NULL.
                // An explicit null also overrides the legacy DB default ('not_scanned').
                scan_engine: null
            };

            const { data, error } = await client.from('file_transfers').insert(payload).select().single();
            if (error) {
                try { await client.storage.from(Files.bucket()).remove([path]); } catch (e) { /* best effort */ }
                throw error;
            }

            const { data: verdict, error: scanError } = await client.functions.invoke(
                'scan-file-transfer',
                { body: { fileTransferId: data.id } }
            );
            if (scanError || !verdict || !['clean', 'infected', 'suspicious'].includes(verdict.status)) {
                // Scanner failure is not a clean verdict. Keep the private object and
                // pending metadata instead of deleting evidence or exposing the file.
                throw new Error((verdict && verdict.detail) || (scanError && scanError.message) ||
                    'The antivirus scan could not complete. The file remains quarantined.');
            }
            return { ...data, scan_status: verdict.status, scan_engine: verdict.engine, scan_detail: verdict.detail || null };
        },

        async listForJob(jobId) {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('file_transfers')
                .select('*')
                .eq('job_id', jobId)
                .eq('scope', 'job')
                .order('created_at', { ascending: true });
            if (error) throw error;
            return Files.decorate(client, data || []);
        },

        async listForProposal(proposalId) {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('file_transfers')
                .select('*')
                .eq('proposal_id', proposalId)
                .order('created_at', { ascending: true });
            if (error) throw error;
            return Files.decorate(client, data || []);
        },

        // PostgREST returns raw rows, so the shared UI's `uploader` name and
        // `can_remove` flag have to be added here to match the local engine.
        async decorate(client, rows) {
            if (!rows.length) return rows;
            const me = (await client.auth.getUser())?.data?.user;
            const ids = Array.from(new Set(rows.map((r) => r.uploaded_by).filter(Boolean)));
            let names = {};
            if (ids.length) {
                const { data: profiles } = await client
                    .from('profiles')
                    .select('id, full_name')
                    .in('id', ids);
                (profiles || []).forEach((p) => { names[p.id] = p.full_name; });
            }
            // Mirror the local engine and the SQL DELETE policy (uploader or
            // admin), otherwise an admin sees no Remove control even though the
            // database would let them delete the row.
            let isAdmin = false;
            if (me) {
                const { data: mine } = await client
                    .from('profiles')
                    .select('role')
                    .eq('id', me.id)
                    .maybeSingle();
                isAdmin = !!(mine && mine.role === 'admin');
            }
            return rows.map((r) => ({
                ...r,
                uploader: { full_name: names[r.uploaded_by] || 'Member' },
                can_remove: !!(me && (r.uploaded_by === me.id || isAdmin))
            }));
        },

        async getDownload(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { data: record, error } = await client
                .from('file_transfers')
                .select('*')
                .eq('id', id)
                .single();
            if (error) throw error;
            if (record.scan_status !== 'clean') {
                throw new Error('This file is quarantined until the server safety scan passes.');
            }

            if (record.storage_provider === 'r2') {
                const endpoint = Files.r2Endpoint();
                if (!endpoint) throw new Error('The secure R2 download service is not configured.');
                const session = (await client.auth.getSession())?.data?.session;
                const token = session && session.access_token;
                if (!token) throw new Error('Your sign-in session expired. Please sign in again.');
                const res = await fetch(endpoint + '/v1/files/' + encodeURIComponent(id), {
                    headers: { Authorization: 'Bearer ' + token }
                });
                if (!res.ok) {
                    let message = 'File download failed (' + res.status + ').';
                    try { const body = await res.json(); message = body.error || message; } catch (e) {}
                    throw new Error(message);
                }
                return { blob: await res.blob(), fileName: record.file_name, mimeType: record.file_type, scanStatus: record.scan_status, scanEngine: record.scan_engine };
            }
            const { data: blob, error: dlError } = await client.storage
                .from(Files.bucket())
                .download(record.storage_path);
            if (dlError) throw dlError;
            return { blob, fileName: record.file_name, mimeType: record.file_type, scanStatus: record.scan_status, scanEngine: record.scan_engine };
        },

        async remove(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { data: record, error } = await client
                .from('file_transfers')
                .select('*')
                .eq('id', id)
                .single();
            if (error) throw error;

            if (record.storage_provider === 'r2') {
                await Files.r2Request(client, '/v1/files/' + encodeURIComponent(id) + '/delete', { method: 'POST' });
                return true;
            }
            const { error: delError } = await client
                .from('file_transfers')
                .delete()
                .eq('id', id);
            if (delError) throw delError;

            await client.storage.from(Files.bucket()).remove([record.storage_path]);
            return true;
        }
    };

    // ========================================================================
    // REMOTE REACHABILITY + LOCAL FALLBACK
    // ------------------------------------------------------------------------
    // The committed Supabase project URL may point at a project that is not
    // (or no longer) reachable. Rather than leaving the marketplace showing an
    // empty feed and blocking every action, we probe the project once and fall
    // back to the browser-local engine (marketplace-local.js) when it is down.
    // When a reachable Supabase project is configured, Supabase is used as-is.
    // ========================================================================
    const REACH_TTL_MS = 30000;
    let _reach = { value: null, at: 0 };
    let _reachProbe = null;

    function localEngine() {
        return window.GahonshLocal || null;
    }

    async function remoteReachable() {
        if (!window.isSupabaseConfigured()) return false;

        const now = Date.now();
        if (_reach.value !== null && (now - _reach.at) < REACH_TTL_MS) {
            return _reach.value;
        }
        // A page load asks several services at once, so without sharing the
        // in-flight probe each caller fired its own request and logged its own
        // "unreachable" warning.
        if (_reachProbe) return _reachProbe;

        _reachProbe = (async () => {
            const base = String(window.GAHONSH_CONFIG.SUPABASE_URL || '').replace(/\/+$/, '');
            let reachable = false;

            if (base) {
                try {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), 4000);
                    // Probe the auth health endpoint with the public publishable key.
                    // It is CORS-enabled and answers 200, so the check stays silent in
                    // the console. A keyless request to /rest/v1/ returns 401, which
                    // the browser logs as a console error and fails the Lighthouse
                    // "no browser errors" audit even though the project is healthy.
                    const res = await fetch(base + '/auth/v1/health', {
                        method: 'GET',
                        cache: 'no-store',
                        headers: { apikey: String(window.GAHONSH_CONFIG.SUPABASE_ANON_KEY || '') },
                        signal: controller.signal
                    });
                    reachable = res.ok;
                    clearTimeout(timer);
                } catch (err) {
                    reachable = false;
                }
            }

            _reach = { value: reachable, at: Date.now() };
            if (!reachable) {
                console.warn('[GahonshDB] Supabase project unreachable — using the local marketplace engine.');
            }
            return reachable;
        })().finally(() => { _reachProbe = null; });

        return _reachProbe;
    }

    /**
     * True when the Supabase project itself holds the member's session. A member
     * who signed in through the local engine — a paused project, or a project
     * that was unreachable when they signed in — has no remote session, so a
     * forced live read can only answer `[]`. That is not proof of "no
     * contracts": it is proof the project cannot answer for this member.
     */
    async function remoteHasSession() {
        const client = await getClient();
        if (!client) return false;
        try {
            const { data } = await client.auth.getSession();
            return !!(data && data.session);
        } catch (err) {
            return false;
        }
    }

    /**
     * True when the marketplace can serve data: either a reachable Supabase
     * project or the local fallback engine. Pages use this to decide whether to
     * attempt real operations (instead of the old isSupabaseConfigured gate,
     * which was true even for a dead project).
     */
    window.isMarketplaceReady = function () {
        return !!localEngine() || window.isSupabaseConfigured();
    };

    /**
     * Wraps a service so each method prefers Supabase, then transparently
     * degrades to the local engine when Supabase is unreachable or the request
     * fails at the network layer. Genuine server-side errors (validation, RLS,
     * duplicates) are surfaced instead of being masked by a local write.
     */
    function isNetworkError(err) {
        if (!err) return false;
        const msg = String(err.message || err);
        return /failed to fetch|networkerror|network error|load failed|aborted|timeout|err_/i.test(msg);
    }

    /**
     * True when the request failed because the remote project has not been
     * provisioned with this feature yet — the table or the storage bucket is
     * missing. That is a deployment gap, not a user error, so the caller may
     * fall back to the local engine. Genuine RLS/validation failures do not
     * match and are still surfaced.
     */
    function isBackendNotProvisioned(err) {
        if (!err) return false;
        const code = String(err.code || err.statusCode || '');
        const msg = String(err.message || err);
        return code === 'PGRST205' || code === 'PGRST202' ||
            /bucket not found|nosuchbucket|relation .* does not exist|could not find the table|could not find the function|function .* does not exist/i.test(msg);
    }

    function withFallback(remoteService, localService, label) {
        const wrapped = {};
        Object.keys(remoteService).forEach(function (name) {
            wrapped[name] = async function () {
                const args = Array.prototype.slice.call(arguments);

                // The public job feed must always try the production API directly.
                // A failed /auth/v1/health preflight can be a false negative (for
                // example, transient health-endpoint/CDN/network behaviour). If we
                // trust that probe here, the feed silently reads this browser's
                // private localStorage store and cannot see jobs posted by clients
                // in another browser. Other services retain the normal fallback.
                const supabaseConfigured = window.isSupabaseConfigured && window.isSupabaseConfigured();
                // A blocked CDN (firewall, ad blocker, offline) leaves no client at
                // all: `getClient()` answers null and there is nothing to call
                // remotely. Without this gate the forced live job feed called
                // `getOpenJobs()` anyway, which threw "could not be initialized", so
                // the feed rendered "We couldn't load live projects" over a seeded
                // local board instead of degrading like every other service.
                const hasClient = supabaseConfigured ? !!(await getClient()) : false;
                const liveJobsFeed = label === 'Jobs' && name === 'getOpenJobs' && hasClient;
                // File bytes and metadata must never silently fall back to this
                // browser's IndexedDB/localStorage when a production Supabase
                // project is configured. A local "success" is invisible to the
                // other contract participant and can mislead users into believing
                // a deliverable was shared. Keep local mode only for intentionally
                // unconfigured/demo deployments.
                const liveFileTransfer = label === 'Files' && supabaseConfigured;
                // Live contract reads must not fall back to per-browser demo storage —
                // but only a client that exists can answer them. With the SDK blocked
                // (ad blocker, firewall, offline) the remote read answered `[]` without
                // throwing, so the portal reported "no contracts" while the local
                // engine held the member's active contract.
                const liveContractsRead = label === 'Contracts'
                    && ['getMyContracts', 'getContractForJob'].includes(name)
                    && supabaseConfigured && hasClient && await remoteHasSession();
                // A contract read with no remote session is the same lie one step
                // further in: the project answers `[]` for a member it does not
                // know, so a paused project (or a member who signed in on the
                // local engine) painted "No contracts yet" over the contract the
                // local engine held. The local engine owns the identity here.
                const contractsNeedSession = label === 'Contracts'
                    && ['getMyContracts', 'getContractForJob'].includes(name)
                    && !liveContractsRead;
                if (!contractsNeedSession && (liveJobsFeed || liveFileTransfer || liveContractsRead || (hasClient && await remoteReachable()))) {
                    try {
                        return await remoteService[name].apply(remoteService, args);
                    } catch (err) {
                        // A failed request proves the project is unreachable in a way
                        // the health probe cannot be wrong about, so the feed may use
                        // the local engine. A PostgREST error (missing table, denied
                        // grant) is not a network failure and still surfaces: falling
                        // back there would split a member's identity between engines.
                        if (!isNetworkError(err) || liveFileTransfer || liveContractsRead) throw err;
                        console.warn('[GahonshDB] ' + label + '.' + name + ' network failure — falling back locally:', err && err.message);
                    }
                }

                if (localService && typeof localService[name] === 'function') {
                    return await localService[name].apply(localService, args);
                }
                throw new Error('Marketplace service is unavailable.');
            };
        });
        return wrapped;
    }

    // Support tickets and the payment record. Both are records: the support
    // thread is private to its member and the owner, and the payment ledger
    // stores what the owner confirmed, with the fee computed on the server.
    const SUPPORT_CATEGORIES = ['General', 'Account', 'Payments', 'Projects', 'Verification', 'Report a problem'];

    const Support = {
        async list() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('support_tickets')
                .select('*')
                .order('last_message_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async messages(ticketId) {
            const client = await getClient();
            if (!client || !ticketId) return [];
            const { data, error } = await client
                .from('support_messages')
                .select('*')
                .eq('ticket_id', ticketId)
                .order('created_at', { ascending: true });
            if (error) throw error;
            return data || [];
        },

        async open({ subject, category = 'General', body } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in to contact support.');
            const cleanSubject = String(subject == null ? '' : subject).trim();
            const cleanBody = String(body == null ? '' : body).trim();
            const cleanCategory = String(category == null ? '' : category).trim() || 'General';
            if (cleanSubject.length < 5 || cleanSubject.length > 140) {
                throw new Error('A subject must be 5 to 140 characters.');
            }
            if (cleanCategory.length > 40) {
                throw new Error('A category can be at most 40 characters.');
            }
            if (cleanBody.length < 10 || cleanBody.length > 4000) {
                throw new Error('A message must be 10 to 4000 characters.');
            }
            const { data, error } = await client.rpc('open_support_ticket', {
                p_subject: cleanSubject,
                p_category: cleanCategory,
                p_body: cleanBody
            });
            if (error) throw error;
            return data;
        },

        async reply(ticketId, body) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const cleanBody = String(body == null ? '' : body).trim();
            if (cleanBody.length < 1 || cleanBody.length > 4000) {
                throw new Error('A message must be 1 to 4000 characters.');
            }
            const { data, error } = await client.rpc('reply_support_ticket', {
                p_ticket_id: ticketId,
                p_body: cleanBody
            });
            if (error) throw error;
            return data;
        },

        async close(ticketId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { error } = await client.rpc('close_support_ticket', { p_ticket_id: ticketId });
            if (error) throw error;
            return true;
        }
    };

    const MEDIA_URL_RE = /^https?:\/\/[^\s"'<>]+$/i;

    function cleanMediaInput({ url, caption } = {}) {
        const cleanUrl = String(url == null ? '' : url).trim();
        const cleanCaption = String(caption == null ? '' : caption).trim();
        if (!MEDIA_URL_RE.test(cleanUrl) || cleanUrl.length > 2048) {
            throw new Error('A media URL must start with http:// or https://.');
        }
        if (cleanCaption.length > 300) {
            throw new Error('A caption can be at most 300 characters.');
        }
        return { url: cleanUrl, caption: cleanCaption || null };
    }

    const Media = {
        async list() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('media_library')
                .select('*')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async add({ url, caption } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const userId = await currentUserId(client);
            if (!userId) throw new Error('Please sign in as the owner.');
            const clean = cleanMediaInput({ url, caption });
            const { data, error } = await client
                .from('media_library')
                .insert({ url: clean.url, caption: clean.caption, created_by: userId })
                .select()
                .single();
            if (error) throw error;
            return data;
        },

        async remove(id) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            if (!id) throw new Error('Choose a media item to remove.');
            const { data, error } = await client
                .from('media_library')
                .delete()
                .eq('id', id)
                .select('id');
            if (error) throw error;
            if (!data || !data.length) {
                throw new Error('That media item was not found, or you do not have permission to remove it.');
            }
            return true;
        }
    };

    const PAYMENT_METHODS = ['upi', 'bank_transfer', 'card', 'other'];

    // Razorpay's checkout script is loaded only when a payment is actually
    // started, and a blocked CDN rejects the promise instead of leaving the
    // button spinning forever.
    let _razorpayScript = null;
    function loadRazorpayCheckout() {
        if (window.Razorpay) return Promise.resolve();
        if (_razorpayScript) return _razorpayScript;
        _razorpayScript = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const timer = setTimeout(() => {
                _razorpayScript = null;
                reject(new Error('The payment window could not be loaded.'));
            }, 15000);
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.async = true;
            script.onload = () => {
                clearTimeout(timer);
                resolve();
            };
            script.onerror = () => {
                clearTimeout(timer);
                _razorpayScript = null;
                reject(new Error('The payment window could not be loaded.'));
            };
            document.head.appendChild(script);
        });
        return _razorpayScript;
    }

    // A fetch to an Edge Function that is not deployed can hang until the
    // browser gives up. The portal waits for this answer before it renders, so
    // an unbounded request leaves the whole dashboard on "Loading". The timer
    // stays active through body parsing, not just until headers arrive.
    async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, { ...options, signal: controller.signal });
            const body = await response.json().catch(() => ({}));
            return { response, body };
        } finally {
            clearTimeout(timer);
        }
    }

    const Payments = {
        async list() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client
                .from('payment_transactions')
                .select('*')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        },

        async record({ contractId, amount, method, reference = null, note = null } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const value = Math.round(Number(amount) * 100) / 100;
            if (!Number.isFinite(value) || value <= 0 || value > 10000000) {
                throw new Error('A payment amount must be between 0 and 10,000,000.');
            }
            if (!PAYMENT_METHODS.includes(method)) {
                throw new Error('Choose a payment method: upi, bank_transfer, card or other.');
            }
            const { data, error } = await client.rpc('record_payment', {
                p_contract_id: contractId,
                p_amount: value,
                p_method: method,
                p_reference: reference ? String(reference).trim() : null,
                p_note: note ? String(note).trim() : null
            });
            if (error) throw error;
            return data;
        },

        // Escrow is funded by a verified provider event, never by this client.
        // These two record the owner's own release/refund; the RPC enforces
        // admin-only, funded-only and a written reason.
        async releaseEscrow({ contractId, note } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const text = String(note || '').trim();
            if (text.length < 10) throw new Error('Write at least 10 characters explaining the release.');
            const { error } = await client.rpc('release_escrow', {
                p_contract_id: contractId,
                p_note: text
            });
            if (error) throw error;
        },

        async refundEscrow({ contractId, note } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const text = String(note || '').trim();
            if (text.length < 10) throw new Error('Write at least 10 characters explaining the refund.');
            const { error } = await client.rpc('refund_escrow', {
                p_contract_id: contractId,
                p_note: text
            });
            if (error) throw error;
        },

        // A release is an approval; this records the proof that money actually
        // left the platform. Only the owner may call it, and the RPC enforces
        // that rule. It moves no money by itself.
        async confirmPayout({ contractId, reference, note } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const ref = String(reference || '').trim();
            const text = String(note || '').trim();
            if (ref.length < 3) throw new Error('Enter the provider or bank reference (3 to 120 characters).');
            if (text.length < 10) throw new Error('Write at least 10 characters describing the payout.');
            const { error } = await client.rpc('confirm_payout', {
                p_contract_id: contractId,
                p_reference: ref,
                p_note: text
            });
            if (error) throw error;
        },

        // Owner-only reconciliation queue: releases without a confirmed payout,
        // failed transfers, refunds after a payout, stale checkouts. An older
        // project without the migration returns an empty list, not an error.
        async paymentIssues() {
            const client = await getClient();
            if (!client) return [];
            const { data, error } = await client.rpc('admin_payment_issues');
            if (error) {
                if (error.code === 'PGRST202' || /admin_payment_issues/i.test(String(error.message || ''))) return [];
                throw error;
            }
            return data || [];
        },

        // A freelancer's provider linked account. The table is RLS-scoped to the
        // caller, and a project without the escrow migration returns null.
        async myPayoutAccount() {
            const client = await getClient();
            if (!client) return null;
            const { data, error } = await client
                .from('payout_accounts')
                .select('*')
                .maybeSingle();
            if (error) {
                if (error.code === 'PGRST205' || /payout_accounts/i.test(String(error.message || ''))) return null;
                throw error;
            }
            return data || null;
        },

        async setPayoutAccount({ freelancerId, provider = 'razorpay', accountId, status = 'pending' } = {}) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const { data, error } = await client.rpc('set_payout_account', {
                p_freelancer_id: freelancerId,
                p_provider: provider,
                p_account_id: accountId,
                p_status: status
            });
            if (error) throw error;
            return data;
        },

        // True only when the deployment has Razorpay keys and the key matches
        // RAZORPAY_MODE. The portal shows the Fund escrow button from this
        // answer, so an unconfigured or mode-mismatched deployment never offers
        // a checkout that cannot succeed.
        async checkoutStatus() {
            const client = await getClient();
            if (!client) return { enabled: false, mode: 'unknown' };
            const base = String(window.GAHONSH_CONFIG?.SUPABASE_URL || '').replace(/\/+$/, '');
            if (!base) return { enabled: false, mode: 'unknown' };
            try {
                const { data } = await client.auth.getSession();
                const { response, body } = await fetchJsonWithTimeout(`${base}/functions/v1/create-payment-order`, {
                    method: 'GET',
                    headers: {
                        apikey: String(window.GAHONSH_CONFIG?.SUPABASE_ANON_KEY || ''),
                        Authorization: `Bearer ${data?.session?.access_token || window.GAHONSH_CONFIG?.SUPABASE_ANON_KEY || ''}`
                    }
                }, 5000);
                return {
                    enabled: response.ok && body.enabled === true,
                    mode: body.mode === 'live' ? 'live' : body.mode === 'test' ? 'test' : 'unknown'
                };
            } catch {
                return { enabled: false, mode: 'unknown' };
            }
        },

        async checkoutAvailable() {
            const status = await Payments.checkoutStatus();
            return status.enabled;
        },

        // The webhook is the only thing that funds escrow, and it can arrive a
        // few seconds after checkout closes. Poll the client's own contract so
        // the page can say "confirming" instead of reloading on an empty state.
        async waitForEscrow(contractId, { timeoutMs = 45000, intervalMs = 3000 } = {}) {
            const client = await getClient();
            if (!client) return null;
            const deadline = Date.now() + Math.max(3000, Number(timeoutMs) || 45000);
            const wait = Math.max(1000, Number(intervalMs) || 3000);
            while (Date.now() < deadline) {
                const controller = new AbortController();
                const timer = setTimeout(
                    () => controller.abort(),
                    Math.max(1000, deadline - Date.now())
                );
                let data = null;
                let error = null;
                try {
                    let query = client
                        .from('contracts')
                        .select('escrow_state')
                        .eq('id', contractId);
                    if (typeof query.abortSignal === 'function') query = query.abortSignal(controller.signal);
                    ({ data, error } = await query.maybeSingle());
                } finally {
                    clearTimeout(timer);
                }
                if (!error && data?.escrow_state && data.escrow_state !== 'none') {
                    return data.escrow_state;
                }
                await new Promise(resolve => setTimeout(resolve, wait));
            }
            return null;
        },

        // The browser sends only the contract id; the function reads the amount
        // from the contract and returns a public order. Escrow is funded by the
        // signed webhook, not by this call. Resolves with the checkout outcome
        // so the page can re-enable the button on dismiss or failure.
        async startCheckout(contractId) {
            const client = await getClient();
            if (!client) throw new Error('Supabase not configured');
            const base = String(window.GAHONSH_CONFIG?.SUPABASE_URL || '').replace(/\/+$/, '');
            const { data } = await client.auth.getSession();
            const token = data?.session?.access_token;
            if (!base || !token) throw new Error('Sign in to fund escrow.');
            const { response, body: order } = await fetchJsonWithTimeout(`${base}/functions/v1/create-payment-order`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: String(window.GAHONSH_CONFIG?.SUPABASE_ANON_KEY || ''),
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({ contract_id: contractId })
            }, 20000);
            if (!response.ok) throw new Error(order.error || 'The checkout could not be started.');
            if (!order.order_id || !order.key_id) {
                throw new Error('The payment provider returned an incomplete order.');
            }
            await loadRazorpayCheckout();
            if (!window.Razorpay) throw new Error('The payment window could not be loaded.');

            return new Promise((resolve, reject) => {
                let settled = false;
                let lastFailure = null;
                const finish = (value) => {
                    if (settled) return;
                    settled = true;
                    resolve(value);
                };
                let checkout;
                try {
                    checkout = new window.Razorpay({
                        key: order.key_id,
                        amount: order.amount,
                        currency: order.currency,
                        name: 'Gahonsh',
                        description: order.mode === 'test'
                            ? 'Test mode — escrow for your contract'
                            : 'Escrow for your contract',
                        order_id: order.order_id,
                        theme: { color: '#0ea5e9' },
                        handler: () => finish({ paid: true, order }),
                        modal: {
                            ondismiss: () => finish(lastFailure
                                ? { paid: false, failed: true, order, error: lastFailure }
                                : { paid: false, dismissed: true, order })
                        }
                    });
                } catch (err) {
                    reject(err);
                    return;
                }
                if (typeof checkout.on === 'function') {
                    // A failed attempt may be retried inside the same checkout.
                    // Record it; settle only when the modal closes, so a later
                    // successful retry still resolves as paid.
                    checkout.on('payment.failed', (resp) => {
                        lastFailure = resp?.error?.description || 'The provider refused the payment.';
                    });
                }
                try {
                    checkout.open();
                } catch (err) {
                    reject(err);
                }
            });
        }
    };

    // Authentication must not depend on the generic reachability preflight.
    // A false-negative /auth/v1/health probe used to route real production
    // members into browser-local demo accounts, where their Supabase password
    // could never authenticate. So the decision is made on facts that cannot
    // flake: does a client actually exist, and did the call fail at the network
    // layer? A configured project with a loaded SDK still goes to Supabase
    // first; only a missing SDK (blocked CDN) or an unreachable project uses
    // the local engine.
    function withAuthRouting(remoteService, localService) {
        // A network failure means the project is not answering right now, so the
        // rest of the page has to keep using the engine that just worked.
        // Without this, sign-up degraded to the local engine and the next read
        // went remote again and answered "no session": signed in, then signed
        // out one call later.
        let localUntil = 0;
        const LOCAL_TTL_MS = 60000;
        const wrapped = {};
        Object.keys(remoteService).forEach(function (name) {
            wrapped[name] = async function () {
                const args = Array.prototype.slice.call(arguments);
                const localMethod = localService && typeof localService[name] === 'function'
                    ? localService[name]
                    : null;
                // `isSupabaseConfigured()` only says a URL and key are on the
                // page. It stays true when the SDK cannot load (blocked CDN) or
                // the project does not answer, and routing on it alone sent
                // sign-in and sign-up to a remote service that can only throw.
                // The rest of the client asks the same question before every
                // call; auth has to ask it too or the marketplace dead-ends at
                // its own front door.
                if (Date.now() >= localUntil && window.isSupabaseConfigured && window.isSupabaseConfigured()) {
                    if (await getClient()) {
                        try {
                            const answer = await remoteService[name].apply(remoteService, args);
                            // Signing out of a project that never held the
                            // session must also clear the local one, or the
                            // offline session returns on the next page load.
                            if (name === 'signOut' && localMethod) {
                                try { await localMethod.apply(localService, args); } catch (e) { /* local session already gone */ }
                            }
                            // A paused or unreachable project answers "no session"
                            // instead of throwing, so a member who signed up on
                            // the local engine was a guest again after every
                            // reload — their account still in this browser, the
                            // header saying "Sign in". Only when the remote
                            // answered empty *and* the project does not answer
                            // is the local session the true one; a remote
                            // session always wins.
                            if (answer || (name !== 'getSession' && name !== 'getCurrentUser') || !localMethod) {
                                return answer;
                            }
                            if (await remoteReachable()) return answer;
                            const localAnswer = await localMethod.apply(localService, args);
                            return localAnswer || answer;
                        } catch (err) {
                            if (!localMethod || !isNetworkError(err)) throw err;
                            localUntil = Date.now() + LOCAL_TTL_MS;
                            console.warn('[GahonshDB] Auth.' + name + ' network failure — falling back locally:', err && err.message);
                        }
                    }
                }
                if (localMethod) {
                    return localMethod.apply(localService, args);
                }
                return remoteService[name].apply(remoteService, args);
            };
        });
        return wrapped;
    }

    const _local = localEngine();
    const AuthProxy = withAuthRouting(Auth, _local && _local.Auth);
    const ProfilesProxy = withFallback(Profiles, _local && _local.Profiles, 'Profiles');
    const PortfolioProxy = withFallback(Portfolio, _local && _local.Portfolio, 'Portfolio');
    const JobsProxy = withFallback(Jobs, _local && _local.Jobs, 'Jobs');
    const ProposalsProxy = withFallback(Proposals, _local && _local.Proposals, 'Proposals');
    const ContractsProxy = withFallback(Contracts, _local && _local.Contracts, 'Contracts');
    const DisputesProxy = withFallback(Disputes, _local && _local.Disputes, 'Disputes');
    const ReportsProxy = withFallback(Reports, _local && _local.Reports, 'Reports');
    const RecordsProxy = withFallback(Records, _local && _local.Records, 'Records');
    const FilesProxy = withFallback(Files, _local && _local.Files, 'Files');
    const MilestonesProxy = withFallback(Milestones, _local && _local.Milestones, 'Milestones');
    const MessagesProxy = withFallback(Messages, _local && _local.Messages, 'Messages');
    const ReviewsProxy = withFallback(Reviews, _local && _local.Reviews, 'Reviews');
    const SavedJobsProxy = withFallback(SavedJobs, _local && _local.SavedJobs, 'SavedJobs');
    const SavedTalentProxy = withFallback(SavedTalent, _local && _local.SavedTalent, 'SavedTalent');
    const JobAlertsProxy = withFallback(JobAlerts, _local && _local.JobAlerts, 'JobAlerts');
    const InvitationsProxy = withFallback(Invitations, _local && _local.Invitations, 'Invitations');
    const CatalogProxy = withFallback(Catalog, _local && _local.Catalog, 'Catalog');
    const NotificationsProxy = withFallback(Notifications, _local && _local.Notifications, 'Notifications');
    const VerificationProxy = withFallback(Verification, _local && _local.Verification, 'Verification');
    const TimesheetsProxy = withFallback(Timesheets, _local && _local.Timesheets, 'Timesheets');
    const SupportProxy = withFallback(Support, _local && _local.Support, 'Support');
    const MediaProxy = withFallback(Media, _local && _local.Media, 'Media');
    const PaymentsProxy = withFallback(Payments, _local && _local.Payments, 'Payments');

    // Export services onto global GahonshDB namespace
    window.GahonshDB = {
        getClient,
        remoteReachable,
        isBackendNotProvisioned,
        Auth: AuthProxy,
        Profiles: ProfilesProxy,
        Portfolio: PortfolioProxy,
        Jobs: JobsProxy,
        Proposals: ProposalsProxy,
        Contracts: ContractsProxy,
        Disputes: DisputesProxy,
        Reports: ReportsProxy,
        Records: RecordsProxy,
        Files: FilesProxy,
        Milestones: MilestonesProxy,
        Messages: MessagesProxy,
        Reviews: ReviewsProxy,
        SavedJobs: SavedJobsProxy,
        SavedTalent: SavedTalentProxy,
        JobAlerts: JobAlertsProxy,
        Invitations: InvitationsProxy,
        Catalog: CatalogProxy,
        Notifications: NotificationsProxy,
        Verification: VerificationProxy,
        Timesheets: TimesheetsProxy,
        Support: SupportProxy,
        Media: MediaProxy,
        Payments: PaymentsProxy
    };
})();
