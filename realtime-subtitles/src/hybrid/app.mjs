// SPDX-License-Identifier: MPL-2.0
// Modified embedded Bergamot wrapper and application, extracted from verified Duo 2 source.
const pageAsset=id=>globalThis.soraPageAssets?.get(id)
const raw=id=>{
 const bytes=pageAsset(id)
 if(!bytes)return document.getElementById('bin-'+id).textContent
 if(bytes.toBase64)return bytes.toBase64()
 let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(s)
}
function unpack(id){const bytes=pageAsset(id);if(bytes)return bytes.slice();const s=raw(id);if(Uint8Array.fromBase64)return Uint8Array.fromBase64(s);const v=atob(s),a=new Uint8Array(v.length);for(let i=0;i<v.length;i++)a[i]=v.charCodeAt(i);return a}
const blob=(id,type='text/javascript',prefix='')=>URL.createObjectURL(new Blob([prefix,unpack(id)],{type}))
const dataBlob=blob
const inlineURL=(id,mime='text/javascript')=>'data:'+mime+';base64,'+raw(id)
const wasm=id=>inlineURL(id,'application/wasm')
const makeASR=()=>new Worker(blob('asr'))
const makeMT=()=>new Worker(blob('worker','text/javascript','const SORA_JS="'+inlineURL('bg')+'",SORA_WASM="'+wasm('bw')+'";'))
/**
 * @typedef {Object} TranslationRequest
 * @property {String} from
 * @property {String} to
 * @property {String} text
 * @property {Boolean} html
 * @property {Integer?} priority
 */

/**
 * @typedef {Object} TranslationResponse
 * @property {TranslationRequest} request
 * @property {{text: string}} target
 */

/**
 * NodeJS compatibility, a thin WebWorker layer around node:worker_threads.
 */
if (!(typeof window !== 'undefined' && window.Worker)) {
    globalThis.Worker = class {
        #worker;

        constructor(url) {
            this.#worker = new Promise(async (accept) => {
                const {Worker} = await import(/* webpackIgnore: true */ 'node:worker_threads');
                accept(new Worker(url));
            });
        }

        addEventListener(eventName, callback) {
            this.#worker.then(worker => worker.on(eventName, (data) => callback({data})));
        }

        postMessage(message) {
            this.#worker.then(worker => worker.postMessage(message));
        }

        terminate() {
            this.#worker.then(worker => worker.terminate());
        }
    }
}

/**
 * Thrown when a pending translation is replaced by another newer pending
 * translation.
 */
export class SupersededError extends Error {}


/**
 * Thrown when a translation was removed from the queue.
 */
export class CancelledError extends Error {}


/**
 * Wrapper around bergamot-translator loading and model management.
 */
 export class TranslatorBacking {
    
    /**
     * @param {{
     *  cacheSize?: number,
     *  useNativeIntGemm?: boolean,
     *  downloadTimeout?: number,
     *  registryUrl?: string
     *  pivotLanguage?: string?
     *  onerror?: (err: Error)
     * }} options
     */
    constructor(options) {
        this.options = options || {};

        this.registryUrl = this.options.registryUrl || 'https://bergamot.s3.amazonaws.com/models/index.json';

        this.downloadTimeout = 'downloadTimeout' in this.options ? parseInt(this.options.downloadTimeout) : 60000;

        /**
         * registry of all available models and their urls
         * @type {Promise<Model[]>}
         */
        this.registry = this.loadModelRegistery();

        /**
         * Map of downloaded model data files as buffers per model.
         * @type {Map<{from:string,to:string}, Promise<Map<string,ArrayBuffer>>>}
         */
        this.buffers = new Map();

        /**
         * @type {string?}
         */
        this.pivotLanguage = 'pivotLanguage' in this.options ? options.pivotLanguage : 'en';
        
        /**
         * A map of language-pairs to a list of models you need for it.
         * @type {Map<{from:string,to:string}, Promise<{from:string,to:string}[]>>}
         */
        this.models = new Map();

        /**
         * Error handler for all errors that are async, not tied to a specific
         * call and that are unrecoverable.
         * @type {(error: Error)}
         */
        this.onerror = this.options.onerror || (err => console.error('WASM Translation Worker error:', err));
    }

    /**
     * Loads a worker thread, and wraps it in a message passing proxy. I.e. it
     * exposes the entire interface of TranslationWorker here, and all calls
     * to it are async. Do note that you can only pass arguments that survive
     * being copied into a message. 
     * @return {Promise<{worker:Worker, exports:Proxy<TranslationWorker>}>}
     */
    async loadWorker() {
        const worker = makeMT();

        /**
         * Incremental counter to derive request/response ids from.
         */
        let serial = 0;

        /**
         * Map of pending requests
         * @type {Map<number,{accept:(any), reject:(Error)}>}
         */
        const pending = new Map();

        // Function to send requests
        const call = (name, ...args) => new Promise((accept, reject) => {
            const id = ++serial;
            pending.set(id, {
                accept,
                reject,
                callsite: { // for debugging which call caused the error
                    message: `${name}(${args.map(arg => String(arg)).join(', ')})`,
                    stack: new Error().stack
                }
            });
            worker.postMessage({id, name, args});
        });

        // … receive responses
        worker.addEventListener('message', function({data: {id, result, error}}) {
            if (!pending.has(id)) {
                console.debug('Received message with unknown id:', arguments[0]);
                throw new Error(`BergamotTranslator received response from worker to unknown call '${id}'`);
            }

            const {accept, reject, callsite} = pending.get(id);
            pending.delete(id);

            if (error !== undefined)
                reject(Object.assign(new Error(), error, {
                    message: error.message + ` (response to ${callsite.message})`,
                    stack: error.stack ? `${error.stack}\n${callsite.stack}` : callsite.stack
                }));
            else
                accept(result);
        });

        // … and general errors
        worker.addEventListener('error', this.onerror.bind(this));

        // Await initialisation. This will also nicely error out if the WASM
        // runtime fails to load.
        await call('initialize', this.options);

        /**
         * Little wrapper around the message passing api of Worker to make it
         * easy to await a response to a sent message. This wraps the worker in
         * a Proxy so you can treat it as if it is an instance of the
         * TranslationWorker class that lives inside the worker. All function
         * calls to it are transparently passed through the message passing
         * channel.
         */
        return {
            worker,
            exports: new Proxy({}, {
                get(target, name, receiver) {
                    // Prevent this object from being marked "then-able"
                    if (name !== 'then')
                        return (...args) => call(name, ...args);
                }
            })
        };
    }

    /**
     * Loads the model registry. Uses the registry shipped with this extension,
     * but formatted a bit easier to use, and future-proofed to be swapped out
     * with a TranslateLocally type registry.
     * @return {Promise<{
     *   from: string,
     *   to: string,
     *   files: {
     *     [part:string]: {
     *       name: string,
     *       size: number,
     *       expectedSha256Hash: string
     *     }
     *   }[]
     * }>}
     */
    async loadModelRegistery() {
        const response = new Response("{\"enja\": {\"srcvocab\": {\"name\": \"enja-srcvocab\", \"expectedSha256Hash\": \"970c98d174fc01e0339fbabbf45af36a4be3f26f819ec1a5ea1189f71e091889\"}, \"model\": {\"name\": \"enja-model\", \"expectedSha256Hash\": \"59ae659f9bb63e4f81f474fe3c03d3f4499434b5f9e779fab7c12a45f31fd562\"}, \"trgvocab\": {\"name\": \"enja-trgvocab\", \"expectedSha256Hash\": \"3b3d9f8f3a034d98d0a476f1794fa79c01e4e98a967ceb6777a66ba2d03ec1e1\"}, \"lex\": {\"name\": \"enja-lex\", \"expectedSha256Hash\": \"edfb7eb47b98a2689b804ab3614c31b24f1257aa54b1154da3d85e1ae8152d9f\"}}, \"koen\": {\"model\": {\"name\": \"koen-model\", \"expectedSha256Hash\": \"7cb30cbc0a86e242084756445268a2346136771c92b884d9b4ebb077f67d5507\"}, \"lex\": {\"name\": \"koen-lex\", \"expectedSha256Hash\": \"b26291f063ce216a74239275f0485534a38111203e59d42a2a56ba62d6eeb196\"}, \"vocab\": {\"name\": \"koen-vocab\", \"expectedSha256Hash\": \"1c72b740ab793cdc3a8f16913dd6b4e806c77421077dd2d85edeb7be38418598\"}}}");

        const registry = await response.json();

        // Add 'from' and 'to' keys for each model.
        return Array.from(Object.entries(registry), ([key, files]) => {
            return {
                from: key.substring(0, 2),
                to: key.substring(2, 4),
                files
            }
        });
    }

    /**
     * Gets or loads translation model data. Caching wrapper around
     * `loadTranslationModel()`.
     * @param {{from:string, to:string}}
     * @return {Promise<{
     *   model: ArrayBuffer,
     *   vocab: ArrayBuffer,
     *   shortlist: ArrayBuffer,
     *   qualityModel: ArrayBuffer?
     * }>}
     */
    getTranslationModel({from, to}, options) {
        const key = JSON.stringify({from, to});

        if (!this.buffers.has(key)) {
            const promise = this.loadTranslationModel({from, to}, options);

            // set the promise so we return the same promise when its still pending
            this.buffers.set(key, promise);

            // But if loading fails, remove the promise again so we can try again later
            promise.catch(err => this.buffers.delete(key))
        }

        return this.buffers.get(key);
    }

    /**
     * Downloads a translation model and returns a set of
     * ArrayBuffers. These can then be passed to a TranslationWorker thread
     * to instantiate a TranslationModel inside the WASM vm.
     * @param {{from:string, to:string}}
     * @param {{signal:AbortSignal?}?}
     * @return {Promise<{
     *   model: ArrayBuffer,
     *   vocab: ArrayBuffer,
     *   shortlist: ArrayBuffer,
     *   qualityModel: ArrayBuffer?
     *   config: string?
     * }>}
     */
    async loadTranslationModel({from, to}, options) {
        performance.mark(`loadTranslationModule.${JSON.stringify({from, to})}`);

        // Find that model in the registry which will tell us about its files
        const entries = (await this.registry).filter(model => model.from == from && model.to == to);

        if (!entries)
            throw new Error(`No model for '${from}' -> '${to}'`);

        const files = entries[0].files;

        const abort = () => reject(new CancelledError('abort signal'));

        // Promise that resolves (or rejects really) when the abort signal hits
        const escape = new Promise((accept, reject) => {
            if (options?.signal)
                options.signal.addEventListener('abort', abort);
        });

        // Download all files mentioned in the registry entry. Race the promise
        // of all fetch requests, and a promise that rejects on the abort signal
        const buffers = Object.fromEntries(await Promise.race([
            Promise.all(Object.entries(files).map(async ([part, file]) => {
                // Special case where qualityModel is not part of the model, and this
                // should also catch the `config` case.
                if (file === undefined || file.name === undefined)
                    return [part, null];

                try {
                    return [part, await this.fetch(file.name, file.expectedSha256Hash, options)];
                } catch (cause) {
                    throw new Error(`Could not fetch ${file.name} for ${from}->${to} model`, {cause});
                }
            })),
            escape
        ]));

        // Nothing to abort now, clean up abort promise
        if (options?.signal)
            options.signal.removeEventListener('abort', abort);

        performance.measure('loadTranslationModel', `loadTranslationModule.${JSON.stringify({from, to})}`);

        let vocabs = [];

        if (buffers.vocab)
            vocabs = [buffers.vocab]
        else if (buffers.trgvocab && buffers.srcvocab)
            vocabs = [buffers.srcvocab, buffers.trgvocab]
        else
            throw new Error(`Could not identify vocab files for ${from}->${to} model among: ${Array.from(Object.keys(files)).join(' ')}`);

        let config = {};

        // For the Ukrainian models we need to override the gemm-precision
        if (files.model.name.endsWith('intgemm8.bin'))
            config['gemm-precision'] = 'int8shiftAll';

        // If quality estimation is used, we need to turn off skip-cost. Turning
        // this off causes quite the slowdown.
        if (files.qualityModel)
            config['skip-cost'] = false;

        // Allow the registry to also specify marian configuration parameters
        if (files.config)
            Object.assign(config, files.config);

        // Translate to generic bergamot-translator format that also supports
        // separate vocabularies for input & output language, and calls 'lex'
        // a more descriptive 'shortlist'.
        return {
            model: buffers.model,
            shortlist: buffers.lex,
            vocabs,
            qualityModel: buffers.qualityModel,
            config
        };
    }

    /**
     * Helper to download file from the web. Verifies the checksum.
     * @param {string} url
     * @param {string?} checksum sha256 checksum as hexadecimal string
     * @param {{signal:AbortSignal}?} extra fetch options
     * @returns {Promise<ArrayBuffer>}
     */
    async fetch(url, checksum, extra) {
        // Rig up a timeout cancel signal for our fetch
        const controller = new AbortController();
        const abort = () => controller.abort();

        const timeout = this.downloadTimeout ? setTimeout(abort, this.downloadTimeout) : null;

        try {
            // Also maintain the original abort signal
            if (extra?.signal)
                extra.signal.addEventListener('abort', abort);

            const options = {
                credentials: 'omit',
                signal: controller.signal,
            };

            if (checksum)
                options['integrity'] = `sha256-${this.hexToBase64(checksum)}`;

            // Disable the integrity check for NodeJS because of
            // https://github.com/nodejs/undici/issues/1594
            if (typeof window === 'undefined')
                delete options['integrity'];

            // Start downloading the url, using the hex checksum to ask
            // `fetch()` to verify the download using subresource integrity 
            const response = new Response(unpack(url));

            // Finish downloading (or crash due to timeout)
            return await response.arrayBuffer();

        } finally {
            if (timeout)
                clearTimeout(timeout);

            if (extra?.signal)
                extra.signal.removeEventListener('abort', abort);
        }
    }

    /**
     * Converts the hexadecimal hashes from the registry to something we can use with
     * the fetch() method.
     */
    hexToBase64(hexstring) {
        return btoa(hexstring.match(/\w{2}/g).map(function(a) {
            return String.fromCharCode(parseInt(a, 16));
        }).join(""));
    }

    /**
     * Crappy named method that gives you a list of models to translate from
     * one language into the other. Generally this will be the same as you
     * just put in if there is a direct model, but it could return a list of
     * two models if you need to pivot through a third language.
     * Returns just [{from:str,to:str}...]. To be used something like this:
     * ```
     * const models = await this.getModels(from, to);
     * models.forEach(({from, to}) => {
     *   const buffers = await this.loadTranslationModel({from,to});
     *   [TranslationWorker].loadTranslationModel({from,to}, buffers)
     * });
     * ```
     * @returns {Promise<TranslationModel[]>}
     */
    getModels({from, to}) {
        const key = JSON.stringify({from, to});

        // Note that the `this.models` map stores Promises. This so that
        // multiple calls to `getModels` that ask for the same model will
        // return the same promise, and the actual lookup is only done once.
        // The lookup is async because we need to await `this.registry`
        if (!this.models.has(key))
            this.models.set(key, this.findModels(from, to));

        return this.models.get(key);
    }

    /**
     * Find model (or model pair) to translate from `from` to `to`.
     * @param {string} from
     * @param {string} to
     * @returns {Promise<TranslationModel[]>}
     */
    async findModels(from, to) {
        const registry = await this.registry;

        let direct = [], outbound = [], inbound = [];

        registry.forEach(model => {
            if (model.from === from && model.to === to)
                direct.push(model);
            else if (model.from === from && model.to === this.pivotLanguage)
                outbound.push(model);
            else if (model.to === to && model.from === this.pivotLanguage)
                inbound.push(model);
        });

        if (direct.length)
            return [direct[0]];

        if (outbound.length && inbound.length)
            return [outbound[0], inbound[0]];

        throw new Error(`No model available to translate from '${from}' to '${to}'`);
    }
}

/**
 * Translator balancing between throughput and latency. Can use multiple worker
 * threads.
 */
export class BatchTranslator {
    /**
     * @param {{
     *  cacheSize?: number,
     *  useNativeIntGemm?: boolean,
     *  workers?: number,
     *  batchSize?: number,
     *  downloadTimeout?: number,
     *  workerUrl?: string,
     *  registryUrl?: string
     *  pivotLanguage?: string?
     * }} options
     */
    constructor(options, backing) {
        if (!backing)
            backing = new TranslatorBacking(options);

        this.backing = backing;

        /**
         * @type {Array<{idle:Boolean, worker:Proxy}>} List of active workers
         * (and a flag to mark them idle or not)
         */
        this.workers = [];

        /**
         * Maximum number of workers
         * @type {number} 
         */
        this.workerLimit = Math.max(options?.workers || 0, 1);

        /**
         * List of batches we push() to & shift() from using `enqueue`.
         * @type {{
         *    id: number,
         *    key: string,
         *    priority: number,
         *    models: TranslationModel[],
         *    requests: Array<{
         *      request: TranslationRequest,
         *      resolve: (response: TranslationResponse),
         *      reject: (error: Error)
         *    }>
         * }}
         */
        this.queue = [];

        /**
         * batch serial to help keep track of batches when debugging
         * @type {Number}
         */
        this.batchSerial = 0;

        /**
         * Number of requests in a batch before it is ready to be translated in
         * a single call. Bigger is better for throughput (better matrix packing)
         * but worse for latency since you'll have to wait for the entire batch
         * to be translated.
         * @type {Number}
         */
        this.batchSize = Math.max(options?.batchSize || 8, 1);

        this.onerror = options?.onerror || (err => console.error('WASM Translation Worker error:', err));
    }
    
    /**
     * Destructor that stops and cleans up.
     */
    async delete() {
        // Empty the queue
        this.remove(() => true);

        // Terminate the workers
        this.workers.forEach(({worker}) => worker.terminate());
    }

    /**
     * Makes sure queued work gets send to a worker. Will delay it till `idle`
     * to make sure the batches have been filled to some degree. Will keep
     * calling itself as long as there is work in the queue, but it does not
     * hurt to call it multiple times. This function always returns immediately.
     */
    notify() {
        setTimeout(async () => {
            // Is there work to be done?
            if (!this.queue.length)
                return;

            // Find an idle worker
            let worker = this.workers.find(worker => worker.idle);

            // No worker free, but space for more?
            if (!worker && this.workers.length < this.workerLimit) {
                try {
                    // Claim a place in the workers array (but mark it busy so
                    // it doesn't get used by any other `notify()` calls).
                    const placeholder = {idle: false};
                    this.workers.push(placeholder);

                    // adds `worker` and `exports` props
                    Object.assign(placeholder, await this.backing.loadWorker());

                    // At this point we know our new worker will be usable.
                    worker = placeholder;
                } catch (e) {
                    this.onerror(new Error(`Could not initialise translation worker: ${e.message}`));
                }
            }

            // If no worker, that's the end of it.
            if (!worker)
                return;

            // Up to this point, this function has not used await, so no
            // chance that another call stole our batch since we did the check
            // at the beginning of this function and JavaScript is only
            // cooperatively parallel.
            const batch = this.queue.shift();

            // Put this worker to work, marking as busy
            worker.idle = false;
            try {
                await this.consumeBatch(batch, worker.exports);
            } catch (e) {
                batch.requests.forEach(({reject}) => reject(e));
            }
            worker.idle = true;

            // Is there more work to be done? Do another idleRequest
            if (this.queue.length)
                this.notify();
        });
    }

    /**
     * The only real public call you need!
     * ```
     * const {target: {text:string}} = await this.translate({
     *   from: 'de',
     *   to: 'en',
     *   text: 'Hallo Welt!',
     *   html: false, // optional
     *   priority: 0 // optional, like `nice` lower numbers are translated first
     * })
     * ```
     * @param {TranslationRequest} request
     * @returns {Promise<TranslationResponse>}
     */
    translate(request) {
        const {from, to, priority} = request;

        return new Promise(async (resolve, reject) => {
            try {
                // Batching key: only requests with the same key can be batched
                // together. Think same translation model, same options.
                const key = JSON.stringify({from, to});

                // (Fetching models first because if we would do it between looking
                // for a batch and making a new one, we end up with a race condition.)
                const models = await this.backing.getModels(request);
                
                // Put the request and its callbacks into a fitting batch
                this.enqueue({key, models, request, resolve, reject, priority});

                // Tell a worker to pick up the work at some point.
                this.notify();
            } catch (e) {
                reject(e);
            }
        });
    }

    /**
     * Prune pending requests by testing each one of them to whether they're
     * still relevant. Used to prune translation requests from tabs that got
     * closed.
     * @param {(request:TranslationRequest) => boolean} filter evaluates to true if request should be removed
     */
    remove(filter) {
        const queue = this.queue;

        this.queue = [];

        queue.forEach(batch => {
            batch.requests.forEach(({request, resolve, reject}) => {
                if (filter(request)) {
                    // Add error.request property to match response.request for
                    // a resolve() callback. Pretty useful if you don't want to
                    // do all kinds of Funcion.bind() dances.
                    reject(Object.assign(new CancelledError('removed by filter'), {request}));
                    return;
                }

                this.enqueue({
                    key: batch.key,
                    priority: batch.priority,
                    models: batch.models,
                    request,
                    resolve,
                    reject
                });
            });
        });
    }

    /**
     * Internal function used to put a request in a batch that still has space.
     * Also responsible for keeping the batches in order of priority. Called by
     * `translate()` but also used when filtering pending requests.
     * @param {{request:TranslateRequest, models:TranslationModel[], key:String, priority:Number?, resolve:(TranslateResponse)=>any, reject:(Error)=>any}}
     */
    enqueue({key, models, request, resolve, reject, priority}) {
        if (priority === undefined)
            priority = 0;
         // Find a batch in the queue that we can add to
         // (TODO: can we search backwards? that would speed things up)
        let batch = this.queue.find(batch => {
            return batch.key === key
                && batch.priority === priority
                && batch.requests.length < this.batchSize
        });

        // No batch or full batch? Queue up a new one
        if (!batch) {
            batch = {id: ++this.batchSerial, key, priority, models, requests: []};
            this.queue.push(batch);
            this.queue.sort((a, b) => a.priority - b.priority);
        }

        batch.requests.push({request, resolve, reject});
    }

    /**
     * Internal method that uses a worker thread to process a batch. You can
     * wait for the batch to be done by awaiting this call. You should only
     * then reuse the worker otherwise you'll just clog up its message queue.
     */
    async consumeBatch(batch, worker) {
        performance.mark('BergamotBatchTranslator.start');

        // Make sure the worker has all necessary models loaded. If not, tell it
        // first to load them.
        await Promise.all(batch.models.map(async ({from, to}) => {
            if (!await worker.hasTranslationModel({from, to})) {
                const buffers = await this.backing.getTranslationModel({from, to});
                await worker.loadTranslationModel({from, to}, buffers);
            }
        }));

        // Call the worker to translate. Only sending the actually necessary
        // parts of the batch to avoid trying to send things that don't survive
        // the message passing API between this thread and the worker thread.
        const responses = await worker.translate({
            models: batch.models.map(({from, to}) => ({from, to})),
            texts: batch.requests.map(({request: {text, html, qualityScores}}) => ({
                text: text.toString(),
                html: !!html,
                qualityScores: !!qualityScores
            }))
        });

        // Responses are in! Connect them back to their requests and call their
        // callbacks.
        batch.requests.forEach(({request, resolve, reject}, i) => {
            // TODO: look at response.ok and reject() if it is false
            resolve({
                request, // Include request for easy reference? Will allow you
                         // to specify custom properties and use that to link
                         // request & response back to each other.
                ...responses[i] // {target: {text: String}}
            });
        });
        
        performance.measure('BergamotBatchTranslator', 'BergamotBatchTranslator.start');
    }
}


/**
 * Translator optimised for interactive use.
 */
export class LatencyOptimisedTranslator {
    /**
     * @type {TranslatorBacking}
     */
    backing;

    /**
     * @type {Promise<{idle:boolean, worker:Worker, exports:Proxy<TranslationWorker>}>}
     */
    worker;

    /**
     * @type {{request: TranslationRequest, accept:(TranslationResponse), reject:(Error)} | null}
     */
    pending;

    /**
     * @param {{
     *  cacheSize?: number,
     *  useNativeIntGemm?: boolean,
     *  downloadTimeout?: number,
     *  workerUrl?: string,
     *  registryUrl?: string
     *  pivotLanguage?: string?
     * }} options
     */
    constructor(options, backing) {
        if (!backing)
            backing = new TranslatorBacking(options);

        this.backing = backing;

        // Exposing the this.loadWorker() returned promise through this.worker
        // so that you can use that to catch any errors that happened during
        // loading.
        this.worker = this.backing.loadWorker().then(worker => ({...worker, idle:true}));
    }

    /**
     * Destructor that stops and cleans up.
     */
    async delete() {
        // Cancel pending translation
        if (this.pending) {
            this.pending.reject(new CancelledError('translator got deleted'));
            this.pending = null;
        }

        // Terminate the worker (I don't care if this fails)
        try {
            const {worker} = await this.worker;
            worker.terminate();
        } finally {
            this.worker = null;
        }
    }
    
    /**
     * Sets `request` as the next translation to process. If there was already
     * a translation waiting to be processed, their promise is rejected with a
     * SupersededError.
     * @param {TranslationRequest} request
     * @return {Promise<TranslationResponse>}
     */
    translate(request, options) {
        if (this.pending)
            this.pending.reject(new SupersededError());
        
        return new Promise((accept, reject) => {
            const pending = {request, accept, reject, options};

            if (options?.signal) {
                options.signal.addEventListener('abort', e => {
                    reject(new CancelledError('abort signal'));
                    if (this.pending === pending)
                        this.pending = null;
                });
            }

            this.pending = pending;
            this.notify();
        });
    }
    
    notify() {
        setTimeout(async () => {
            if (!this.pending)
                return;

            // Catch errors such as the worker not working
            try {
                // Possibly wait for the worker to finish loading. After it loaded
                // these calls are pretty much instantaneous.
                const worker = await this.worker;

                // Is another notify() call hogging the worker? Then stop.
                if (!worker.idle)
                    return;

                // Claim the pending translation request.
                const {request, accept, reject, options} = this.pending;
                this.pending = null;

                // Mark the worker as occupied
                worker.idle = false;
                    
                try {
                    const models = await this.backing.getModels(request)

                    await Promise.all(models.map(async ({from, to}) => {
                        if (!await worker.exports.hasTranslationModel({from, to})) {
                            const buffers = await this.backing.getTranslationModel({from, to}, {signal: options?.signal});
                            await worker.exports.loadTranslationModel({from, to}, buffers);
                        }
                    }));

                    const {text, html, qualityScores} = request;
                    const responses = await worker.exports.translate({
                        models: models.map(({from,to}) => ({from, to})),
                        texts: [{text, html, qualityScores}]
                    });

                    accept({request, ...responses[0]});
                } catch (e) {
                    reject(e);
                }

                worker.idle = true;

                // Is there more work to be done? Do another idleRequest
                if (this.pending)
                    this.notify();
            } catch (e) {
                this.backing.onerror(e);
            }
        });
    }
}

async function translator(){
 const mt=new LatencyOptimisedTranslator({registryUrl:'embedded'})
 const tr=async(text,from,signal)=>{const out=(await mt.translate({from,to:'ja',text},{signal})).target.text;if(from==='en'&&out&&!signal?.aborted){if(cache.size>=48)cache.delete(cache.keys().next().value);cache.set('line:'+text,out)}return out}
 const run=async(text,lang,signal)=>{
  if(text.includes('\n')){
   const lines=[];for(const line of text.split('\n'))lines.push(/[a-zA-Z]/.test(line)&&!/[\u3040-\u9fff]/u.test(line)?(cache.get('line:'+line)||await tr(line,'en',signal)):line)
   return lines.join('\n')
  }
  if(/[가-힣]/u.test(text))return tr(text,'ko',signal)
  if(!/[ぁ-ヿ一-龯]/u.test(text))return tr(text,'en',signal)
  const parts=text.split(/([A-Za-z][A-Za-z0-9.,'!? -]{3,})/g)
  for(let i=1;i<parts.length;i+=2)if(parts[i].trim().split(/\s+/).length>1)parts[i]=await tr(parts[i],'en',signal)
  return parts.join('')
 }
 await run('Hello.','ja');return run
}
const $=id=>document.getElementById(id)
const worker=makeASR()
let player,mediaUrl;function closeFile(){if(player){player.onended=player.onerror=null;player.pause();player.removeAttribute('src');player.load();URL.revokeObjectURL(mediaUrl);player=null}}
let sendTail,translate,session,ctx,stream,source,tap,ending,ended,current,offset,active
const stamp=()=>performance.timeOrigin+performance.now()
const cache=new Map()
const queue=[],rows=new Map()
const state=s=>$('state').textContent=s
function emit(data){
 window.dispatchEvent(new CustomEvent('caption',{detail:{v:1,session,lang:$('lang').value,at:Math.round(performance.now()),...data}}))
}
function fail(e){console.error(e);$('error').textContent=String(e)}
worker.onerror=e=>fail(e.message)
$('boot').disabled=false;$('boot').textContent='モデルを準備';$('boot').onclick=async()=>{
 const t=performance.now()
 $('mode').disabled=true;$('boot').disabled=true
 $('error').textContent=''
 $("engine").disabled=true; $("lang").disabled=$("engine").value==="fast"
 state('モデルを読み込み中…')
 try{
 const asr=new Promise((resolve,reject)=>{
 worker.onmessage=({data})=>data==='ready'?resolve():reject(data.error)
 $('quality').disabled=true;{const enc=unpack('mixed-encoder'),dec=unpack('mixed-decoder');worker.postMessage({type:'load',enc,dec,mode:$('mode').value,opts:JSON.parse(new TextDecoder().decode(unpack('mixed-generation'))),vocab:JSON.parse(new TextDecoder().decode(unpack('mixed-vocab'))),mjs:inlineURL('ortm'),wasm:wasm('ortw')},[enc.buffer,dec.buffer])}
 })
 ;[translate]=await Promise.all([translator($('engine').value),asr])
 const ms=Math.round(performance.now()-t)
 emit({type:'ready',ms,quality:$('quality').value,engine:$('engine').value})
 $('metrics').textContent='初回ロード '+(ms/1000).toFixed(2)+' 秒'
 worker.onmessage=({data})=>{
 if(data.japanese){
   const url=blob('chibiJS'),j=new Worker(url)
   const finish=v=>{j.terminate();URL.revokeObjectURL(url);worker.postMessage({jpResult:true,...v})}
   j.onmessage=e=>finish(e.data);j.onerror=e=>finish({error:e.message})
   const weights=unpack('chibi'),code=unpack('chibiW'),audio=data.japanese
   j.postMessage({weights,code,audio},[weights.buffer,code.buffer,audio.buffer]);return
  }
  if(data.ack){audioPending=Math.max(0,audioPending-data.ack);return}
 if(data.error){fail(data.error);stop();ended=true;drain();return}
 if(data==='done'){ended=true;drain();return}
 update(data)
 }
 $('boot').hidden=true
 idle()
 }catch(e){
  fail(e)
  if($('engine').value==='gpu'){
   state('GPUを利用できません。再読み込み後、英語優先またはCPUを選択してください')
  }else state('デスクトップ版ChromeまたはEdgeでファイルを開き直してください')
 }
}
function idle(){
 $('controls').disabled=false
 state('入力待ち');$('lag').textContent='';audioPending=0
}
// Deltas describe a full replacement, never a confidence score or a committed prefix.
function revision(previous='',next=''){
 const a=Array.from(previous),b=Array.from(next)
 let common=0
 while(common<a.length && a[common]===b[common])common++
 return {keep:common,rollback:a.length-common,append:b.slice(common).join('')}
}
function update(data){
 const {id,text,final}=data
 let row=rows.get(id)
 if(!row){
  
  if($('history').childElementCount>100)$('history').lastElementChild.remove()
  current=document.createElement('article')
  current.innerHTML='<em></em><strong></strong><span></span>'
  $('live').replaceChildren(current)
  row={el:current,rev:0,finalPending:false}
  rows.set(id,row)
 }
 const rev=++row.rev
 if(final)row.finalPending=true
 const [badge,out,src]=row.el.children
 const same=src.textContent===text
 const sourceDelta=revision(src.textContent,text)
 if(!final && sourceDelta.keep && sourceDelta.append){
  const tail=document.createElement('span')
  tail.className='tail'
  tail.textContent=sourceDelta.append
  src.replaceChildren(Array.from(text).slice(0,sourceDelta.keep).join(''),tail)
 }else src.textContent=text
 badge.textContent=final?'翻訳中':''
 if(!out.textContent && !same)out.textContent='…'
 const item={...data,sourceDelta,queued:stamp(),rev,type:'asr'}
 if(!final && text.length<2){out.textContent="";emit(item);return}
 emit(item)
 // Let a running translation finish; its worker cannot interrupt decoding. Keep only the newest queued revision.
 for(let i=queue.length-1;i>=0;i--)if(queue[i].id===id)queue.splice(i,1)
 queue.push(item)
 drain()
}
async function drain(){
 if(active)return
 if(!queue.length){
  if(ended){emit({type:'done'});idle()}
  return
 }
 const job=queue.shift()
 const {id,rev,text,final,end}=job
 const row=rows.get(id)
 const [badge,out]=row.el.children
 const controller=new AbortController()
 active={id,text,controller}
 let published=false
 try{
 const started=stamp()
 const key=JSON.stringify([$('lang').value,text])
 const cacheHit=cache.has(key)
 const result=cacheHit?cache.get(key):text?await translate(text,$('lang').value,controller.signal):''
 if(result && !cacheHit){
  if(cache.size>=48)cache.delete(cache.keys().next().value)
  cache.set(key,result)
 }
 if(row.rev!==rev && (row.finalPending || row.el!==current))return
 const latency=final?Math.round(performance.now()-offset-end):undefined

 row.el.classList.toggle('done',final)
 out.textContent=result||'（結果なし）'
 const painted=stamp()
 badge.textContent=final?'確定 ・ '+Math.round(painted-job.voiceAt)+' ms':''
 const {voiceAt,received,began,recognized,queued}=job
 const timing=final?Object.fromEntries(Object.entries({
  input:voiceAt-performance.timeOrigin-offset-end,
  boundary:received-voiceAt,
  backlog:began-received,
  decode:recognized-began,
  dispatch:queued-recognized,
  queue:started-queued,
  mt:painted-started,
  observed:painted-voiceAt
 }).map(([k,v])=>[k,Math.round(v)])):undefined
 const targetDelta=revision(row.previous,result)
 row.previous=result
 published=true
 emit({...job,type:'caption',result,audioClockLatency:latency,latency:timing?.observed,timing,cacheHit,targetDelta})
 }catch(e){
 if(row.rev===rev){badge.textContent='翻訳失敗';fail(e);emit({...job,type:'error',error:String(e)})}
 }finally{
 if(!published && row.rev!==rev)emit({...job,type:'discard'})
 if(final)rows.delete(id)
 active=null;drain()
 }
}
async function start(input){
 $('controls').disabled=true
 $('error').textContent=''
 session=crypto.randomUUID()
 rows.clear();cache.clear()
 ending=ended=false
 state('入力を準備中')
 try{
 ctx=new AudioContext({sampleRate:16000})
 await ctx.resume()
 if(!input){
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,...($('inputs').value?{deviceId:{exact:$('inputs').value}}:{})}})
  devices();source=ctx.createMediaStreamSource(stream)
  stream.getAudioTracks()[0].onended=stop
 }else if(input instanceof File){
  player=new Audio();mediaUrl=URL.createObjectURL(input)
  source=ctx.createMediaElementSource(player);source.connect(ctx.destination)
  player.src=mediaUrl
  player.onended=()=>setTimeout(()=>{if(source===local)stop()},100)
  player.onerror=()=>{fail('音声を再生できません');if(!ending)stop()}
 }else{
  const buf=await ctx.decodeAudioData(await input.arrayBuffer())
  source=ctx.createBufferSource()
  source.buffer=buf
  source.connect(ctx.destination)
  source.onended=()=>setTimeout(()=>{if(source===local)stop()},100)
 }
 const local=source
 await ctx.audioWorklet.addModule(inlineURL('tap.js'))
 tap=new AudioWorkletNode(ctx,'tap')
 // One packet per native Chibi level block. Keep the original arrival clocks.
 let pcm=new Int16Array(1024),times=new Float64Array(8),used=0
 sendTail=()=>{
  if(!used)return
  worker.postMessage({pcm:pcm.subarray(0,used),times},[pcm.buffer,times.buffer])
  pcm=new Int16Array(1024);times=new Float64Array(8);used=0
 }
 tap.port.onmessage=({data})=>{
  if(ending||pressure(data))return
  if((!input && $("quality").value==="standard")||data.length!==128){
   sendTail()
   worker.postMessage({pcm:data,received:stamp()},[data.buffer]);return
  }
  times[used/128]=stamp()
  pcm.set(data,used);used+=128
  if(used===1024)sendTail()
 }
 worker.postMessage('start')
 offset=performance.now()
 if(!input&&window.MediaStreamTrackProcessor&&window.AudioData){
 const accept=tap.port.onmessage
 
 readMic(stream.getAudioTracks()[0],ctx,accept)
 }else source.connect(tap).connect(ctx.destination)
 if(player)await player.play();else if(input)source.start()
 $('pause').hidden=$('stop').hidden=false
 $('pause').textContent='一時停止'
 state(input?'音声を再生中':'マイク入力中')
 }catch(e){
 if(ending)return;closeFile();fail(e);stream?.getTracks().forEach(t=>t.stop());stream=null
 await ctx?.close();idle()
 }
}
async function readMic(track,context,accept){
 const reader=new MediaStreamTrackProcessor({track,maxBufferSize:100}).readable.getReader()
 let rate=0,filters,history=new Float32Array(32),index=0,pos=0,out=new Int16Array(128),used=0,prev=null
 try{
  while(!ending){
   const {done,value:v}=await reader.read()
   if(done)break
   try{
    if(ending||context.state!=='running'){prev=null;continue}
    if(rate!==v.sampleRate){
     rate=v.sampleRate;pos=0;history.fill(0)
     const cutoff=Math.min(.95,14500/rate)
     filters=Array.from({length:161},(_,p)=>{
      const a=Array.from({length:32},(_,i)=>{const x=i-16+p/160;return (x?Math.sin(Math.PI*cutoff*x)/(Math.PI*x):cutoff)*(.5+.5*Math.cos(Math.PI*x/16))})
      const total=a.reduce((s,y)=>s+y,0);return a.map(y=>y/total)
     })
    }
    const n=v.numberOfFrames,channels=v.numberOfChannels,x=new Float32Array(n),tmp=new Float32Array(n)
    for(let c=0;c<channels;c++){
     v.copyTo(tmp,{planeIndex:c,format:'f32-planar'})
     for(let i=0;i<n;i++)x[i]+=tmp[i]/channels
    }
    if(prev!==null&&v.timestamp-prev>50000)$('error').textContent='マイク時刻に50ms以上の空きがあります。入力機器と負荷を確認してください。'
    prev=v.timestamp+n*1e6/rate
    for(let i=0;i<n;i++){
     history[index++&31]=x[i]
     while(pos<16000){
      let y=0,f=filters[Math.round(pos/100)]
      for(let j=0;j<32;j++)y+=history[(index-1-j)&31]*f[j]
      out[used++]=Math.max(-32768,Math.min(32767,Math.round(y*32768)))
      if(used===128){accept({data:out});used=0;out=new Int16Array(128);if(ending)return}
      pos+=rate
     }
     pos-=16000
    }
   }finally{v.close()}
  }
 }catch(e){if(!ending){fail(e);stop()}}
 finally{reader.releaseLock();if(!ending)stop()}
}

function stop(){
 if(ending)return
 ending=true
 source.disconnect();closeFile()
 stream?.getTracks().forEach(t=>t.stop())
 stream=null
 sendTail?.();tap?.port.close()
 ctx.close()
 worker.postMessage('end')
 $('pause').hidden=$('stop').hidden=true
 state('残りの字幕を確定中…')
}
let pausedAt
$('pause').onclick=async()=>{
 if(ctx.state==='running'){
  player?.pause();await ctx.suspend()
  pausedAt=performance.now()
  $('pause').textContent='再開'
  state('一時停止中')
 }else{
  await ctx.resume()
  if(player)await player.play();offset+=performance.now()-pausedAt
  $('pause').textContent='一時停止'
  state(stream?'マイク入力中':'音声を再生中')
 }
}
$('stop').onclick=stop
$('mic').onclick=()=>start()
$('file').onchange=e=>{if(e.target.files[0])start(e.target.files[0]);e.target.value=''}
let historyItems=[],audioPending=0,sent=0,missed=0,oscQ=[],sending=false,config=null
const token=location.hash.slice(1)
if(location.hostname==='127.0.0.1'&&/^[a-f0-9]{48}$/.test(token)){
 $('bridge').hidden=false;$('offline').hidden=true
}
const oscOpts=['host','port','addr','content','when']
$('enable').onclick=()=>{
 if(config){config=null;oscQ.length=0;$('osc').textContent='送信オフ'}
 else{
  let host=$('host').value.trim(),port=Number($('port').value),addr=$('addr').value.trim()
  if(!/^(\d{1,3}\.){3}\d{1,3}$/.test(host)||host.split('.').some(x=>Number(x)>255||String(Number(x))!==x)||+host.split('.')[0]>=224||+host.split('.')[0]===0||port<1||port>65535||!Number.isInteger(port)||!/^\/[a-zA-Z0-9_./-]{1,100}$/.test(addr)){ $('osc').textContent='宛先IPv4、ポート、アドレスを確認してください';return }
  if(!host.startsWith('127.')&&!confirm(host+':'+port+' に字幕を平文で送信しますか？'))return
  config={host,port,addr,when:$('when').value,content:$('content').value};sent=missed=0;$('osc').textContent='送信中 '+host+':'+port
 }
 $('enable').textContent=config?'送信停止':'送信開始'
 oscOpts.forEach(id=>$(id).disabled=!!config)
}
async function pump(){
 if(sending)return;sending=true
 while(config&&oscQ.length){
  const cfg=config,item=oscQ.shift()
  try{const r=await fetch('/osc',{method:'POST',headers:{'X-Sora':token,'Content-Type':'application/json'},body:JSON.stringify(item),signal:AbortSignal.timeout(2500)})
  if(!r.ok)throw Error(r.status);if(cfg===config)sent++}catch(e){if(cfg===config)missed++}
  if(config===cfg)$('osc').textContent='送信済 '+sent+'　失敗・破棄 '+missed+'　'+cfg.host+':'+cfg.port
 }
 sending=false
}
function trim(){while(historyItems.length>+$('limit').value){historyItems.pop();$('history').lastElementChild.remove()}$('count').textContent=historyItems.length+' / '+$('limit').value}
$('limit').onchange=trim
$('view').onchange=()=>document.body.classList.toggle('english',$('view').value==='en')
$('clear').onclick=()=>{historyItems=[];$('history').replaceChildren();cache.clear();trim();if(!rows.size)$('live').replaceChildren()}
$('save').onclick=()=>{
 const a=document.createElement('a');a.download='sora-'+Date.now()+'.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify([...historyItems].reverse(),null,2)],{type:'application/json'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
async function devices(){
 try{const list=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audioinput'&&x.deviceId)
 const el=$('inputs'),id=el.value;el.replaceChildren(new Option('既定のマイク',''))
 list.filter(x=>x.deviceId!=='default').forEach((x,i)=>el.add(new Option(x.label||'マイク '+(i+1),x.deviceId)))
 if(list.some(x=>x.deviceId===id))el.value=id
 }catch{}
}
navigator.mediaDevices?.addEventListener('devicechange',devices);devices();trim()
window.addEventListener('caption',({detail:d})=>{
 if(d.type==='done'){$('level').value=0;audioPending=0}
 if(d.type!=='caption'||!d.text)return
 if(d.final){
 const item={time:new Date().toISOString(),source:d.text,translation:d.result,latencyMs:d.latency}
 historyItems.unshift(item)
 let el=document.createElement('article')
 for(const [tag,txt] of [['small',new Date().toLocaleTimeString()+'　'+d.latency+' ms'],['strong',d.result],['span',d.text]]){
 let child=document.createElement(tag);child.textContent=txt;el.append(child)}
 $('history').prepend(el);trim()
 }
 if(config&&(d.final||config.when==='all')){
 let text=config.content==='ja'?d.text:config.content==='both'?d.text+'\n'+d.result:d.result
 if(!text)return
 if(oscQ.length>=32){const idx=oscQ.findIndex(x=>!x.final);missed++;if(idx<0)return;oscQ.splice(idx,1)}
 oscQ.push({...config,text,final:d.final});pump()
 }
})
let lastMeter=0
function pressure(data){
 audioPending+=data.length/16
 if(performance.now()-lastMeter>100){
 lastMeter=performance.now();let peak=0;for(let v of data)peak=Math.max(peak,Math.abs(v))
 $('level').value=Math.min(1,peak/16000)
 $('lag').textContent=(audioPending>3000?'処理遅延　':'')+'音声待ち '+(audioPending/1000).toFixed(1)+' 秒　翻訳待ち '+queue.length
 }
 if(audioPending>15000||queue.length>24){fail('負荷が高いため入力を停止しました。残りの確定後に再開できます。');stop();return true}
}

