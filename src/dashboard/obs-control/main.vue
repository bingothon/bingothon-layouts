<template>
    <v-app>
        <span v-if="hostsSpeakingDuringIntermission">Hosts are currently speaking!</span>
        <span>Last intermission: {{ timeSinceLastIntermission }}</span>
        <div v-if="obsConnectionStatus === 'disconnected'">Currently disconnected :(</div>
        <div v-if="obsConnectionStatus === 'error'">OBS connection error monkaS</div>
        <div v-if="obsConnectionStatus === 'disabled'">OBS is disabled, nothing to see here</div>
        <div v-if="obsConnectionStatus === 'connecting'">connecting...</div>
        <div v-if="obsConnectionStatus === 'connected'">
            Current Scene: {{ currentScene }}
            <v-btn :loading="isTransitioning" :disabled="disableTransition()" @click="quickTransition">{{
                quickTransitionButtonText
            }}</v-btn>
            <v-btn :disabled="!isTransitioning" @click="cancelQuickTransition">Cancel Transition</v-btn>
            <div>
                Audio Preset:
                <v-row>
                    <v-radio-group v-model="obsStreamMode" :value="obsStreamMode">
                        <v-col v-for="(mode, i) in obsStreamModes" :key="i">
                            <v-radio
                                :id="`mode-${mode.mode}`"
                                :key="mode.mode"
                                :value="mode.mode"
                                :label="mode.label"
                                @change="changeOBSStreamMode(mode.mode)"
                            />
                        </v-col>
                    </v-radio-group>
                </v-row>
            </div>
            <div v-for="(audio, i) in obsAudioSources" :key="i">
                {{ audio[0] }}:
                <v-row>
                    <v-col>
                        <v-slider
                            :value="audio[1].baseVolume * 100"
                            @change="updateAudioSourceBaseVolume(audio[0], $event)"
                        />
                        <v-progress-linear
                            :color="obsAudioLevel(audio[0]) > 95 ? 'red' : 'green'"
                            class="stream-volume-multiplier"
                            min="0"
                            max="100"
                            :value="obsAudioLevel(audio[0])"
                        />
                    </v-col>
                    <v-col>
                        <v-btn
                            :disabled="!canTriggerAudioFade(audio[1].fading)"
                            @click="toggleAudioFade(audio[0])"
                            :title="isAudioUnmuted(audio[1].fading) ? 'currently unmuted' : 'currently muted'"
                        >
                            <v-icon v-if="isAudioUnmuted(audio[1].fading)"> mdi-volume-high</v-icon>
                            <v-icon v-else> mdi-volume-off</v-icon>
                        </v-btn>
                    </v-col>
                </v-row>
            </div>
            <div class="previewImgContainer">
                <v-checkbox dark v-model="obsPreviewImgActive" label="Activate Preview"></v-checkbox>
                <!--                <v-select v-model="obsPreviewImgSource" label="Preview Img Scene" :items="sceneNameList"> </v-select>-->
                <img :style="{ width: '100%' }" v-if="obsPreviewImgData" :src="obsPreviewImgData" />
            </div>
            <v-select v-model="previewScene" :items="sceneNameList" label="Preview Scene"></v-select>
            <v-btn @click="doTransition">
                {{ transitionText }}
            </v-btn>
        </div>
        <v-text-field v-model="twitchStreamDelay" type="number" label="Stream Delay (ms)"></v-text-field>
        <v-text-field v-model="additionalAudioDelay" type="number" label="Additional Audio Delay (ms)"></v-text-field>
    </v-app>
</template>

<script lang="ts">
    import { Component, Vue } from 'vue-property-decorator';
    import { DiscordDelayInfo, ObsDashboardAudioSources, ObsStreamMode } from '../../../schemas';
    import { getReplicant, store } from '../../browser-util/state';

    const bundleName = 'bingothon-layouts';
    const intermissionStartScene = '(ads) intermission';
    const gameScene = 'game';

    @Component({})
    export default class OBSControl extends Vue {
        timeSinceLastIntermission: string = '';
        lastIntermissionInterval: NodeJS.Timeout | null = null;
        isTransitioning: boolean = false;
        transitionTimeout: NodeJS.Timeout | null = null;

        mounted() {
            this.lastIntermissionInterval = setInterval(() => {
                const totalS = new Date().getTime() / 1000 - store.state.lastIntermissionTimestamp;
                const mins = (totalS / 60).toFixed(0);
                const secs = (totalS % 60).toFixed(0);
                this.timeSinceLastIntermission = mins + ':' + secs.padStart(2, '0');
            }, 1000);
        }

        destroyed() {
            if (this.lastIntermissionInterval) {
                clearInterval(this.lastIntermissionInterval);
                this.lastIntermissionInterval = null;
            }
        }

        isIntermissionLikeScene(scene: string): boolean {
            return scene.toLowerCase().includes('intermission') || scene.toLowerCase() == 'videoplayer';
        }

        disableTransition(): boolean {
            return this.adTimer > 0 || this.isTransitioning;
        }

        get quickTransitionButtonText(): string {
            if (this.isTransitioning) {
                return 'Transitioning...';
            }
            if (this.transitionText != 'Transition') {
                return this.transitionText;
            }
            if (this.isIntermissionLikeScene(this.currentScene)) {
                return 'Transition to Game';
            }
            return 'Start Intermission';
        }

        get transitionText(): string {
            if (this.adTimer > 0) {
                return 'Playing ' + this.adTimer + 's Twitch ads';
            }
            return 'Transition';
        }

        get adTimer(): number {
            return store.state.twitchCommercialTimer.secondsRemaining;
        }

        get obsStreamModes(): { label: string; mode: ObsStreamMode }[] {
            // removing runner commentary because there is currently no way to get Twitch Delay
            // return ['external-commentary', 'runner-commentary', 'racer-audio-only'];
            return [
                {
                    label: 'Capture Discord via Stream PC (external commentary, no delay)',
                    mode: 'external-commentary'
                },
                {
                    label: 'Capture Discord via Stream PC (runner commentary, twitch delay)',
                    mode: 'runner-commentary'
                },
                { label: "Capture Discord via runner's stream", mode: 'racer-audio-only' }
            ];
        }

        get hostsSpeakingDuringIntermission(): boolean {
            return store.state.hostsSpeakingDuringIntermission.speaking;
        }

        get obsConnectionStatus(): string {
            return store.state.obsConnection.status;
        }

        get currentScene(): string {
            return store.state.obsCurrentScene;
        }

        get previewScene(): string {
            return store.state.obsPreviewScene;
        }

        set previewScene(scene: string) {
            getReplicant('obsPreviewScene').value = scene;
        }

        get obsAudioLevels() {
            return store.state.obsAudioLevels;
        }

        obsAudioLevel(sourceName: string): number {
            return this.obsAudioLevels?.[sourceName]?.volume ?? 0;
        }

        get obsAudioSources(): [string, any][] {
            return Object.entries(store.state.obsDashboardAudioSources);
        }

        updateAudioSourceBaseVolume(audioSource: string, newVal: number) {
            getReplicant<ObsDashboardAudioSources>('obsDashboardAudioSources').value[audioSource].baseVolume =
                newVal / 100;
        }

        get sceneNameList(): string[] {
            return store.state.obsSceneList.map((s) => s.sceneName);
        }

        // get discordAudioDelay(): string {
        //     return `${store.state.discordDelayInfo.discordAudioDelayMs}`;
        // }

        // set discordAudioDelay(delay: string) {
        //     getReplicant<DiscordDelayInfo>('discordDelayInfo').value.discordAudioDelayMs = parseInt(delay, 10);
        // }

        // get discordAudioDelaySync(): boolean {
        //     return store.state.discordDelayInfo.discordAudioDelaySyncStreamLeader;
        // }

        // set discordAudioDelaySync(sync: boolean) {
        //     getReplicant<DiscordDelayInfo>('discordDelayInfo').value.discordAudioDelaySyncStreamLeader = sync;
        // }

        get twitchStreamDelay(): string {
            return `${store.state.discordDelayInfo.streamDelayMs}`;
        }

        set twitchStreamDelay(delay: string) {
            getReplicant<DiscordDelayInfo>('discordDelayInfo').value.streamDelayMs = parseInt(delay, 10);
        }

        get additionalAudioDelay(): string {
            return `${store.state.discordDelayInfo.additionalAudioDelayMs}`;
        }

        set additionalAudioDelay(delay: string) {
            getReplicant<DiscordDelayInfo>('discordDelayInfo').value.additionalAudioDelayMs = parseInt(delay, 10);
        }

        // get discordDisplayDelaySync(): boolean {
        //     return store.state.discordDelayInfo.discordDisplayDelaySyncStreamLeader;
        // }

        // set discordDisplayDelaySync(sync: boolean) {
        //     getReplicant<DiscordDelayInfo>('discordDelayInfo').value.discordDisplayDelaySyncStreamLeader = sync;
        // }

        get obsPreviewImgData(): string | undefined {
            return store.state.obsPreviewImg.screenshot;
        }

        get obsPreviewImgActive(): boolean {
            return store.state.obsPreviewImg.active;
        }

        set obsPreviewImgActive(val: boolean) {
            NodeCG.sendMessageToBundle('obsremotecontrol:setPreviewImgActive', bundleName, { active: val });
        }

        get obsPreviewImgSource(): string {
            return store.state.obsPreviewImg.source ?? 'game';
        }

        set obsPreviewImgSource(val: string) {
            NodeCG.sendMessageToBundle('obsremotecontrol:setPreviewImgSource', bundleName, { source: val });
        }

        get obsStreamMode(): ObsStreamMode {
            return store.state.obsStreamMode;
        }

        set obsStreamMode(mode: ObsStreamMode) {
            getReplicant<ObsStreamMode>('obsStreamMode').value = mode;
        }

        changeOBSStreamMode(mode: ObsStreamMode) {
            getReplicant<ObsStreamMode>('obsStreamMode').value = mode;
        }

        doTransition() {
            nodecg.sendMessageToBundle('obs:transition', bundleName);
        }

        doSceneTransition(scene: string) {
            nodecg.sendMessageToBundle('obs:transition', bundleName, { sceneName: scene });
        }

        quickTransition() {
            this.isTransitioning = true;
            const nextScene = this.isIntermissionLikeScene(this.currentScene) ? gameScene : intermissionStartScene;
            if (!(this.obsStreamMode === 'external-commentary')) {
                nodecg.sendMessageToBundle('obsRemotecontrol:forceSetObsVoiceDelay', bundleName);
                this.transitionTimeout = setTimeout(() => {
                    this.doQickTransition(nextScene);
                }, parseInt(this.twitchStreamDelay, 10) + parseInt(this.additionalAudioDelay, 10));
            } else {
                this.doQickTransition(nextScene);
            }
        }

        doQickTransition(nextScene: string) {
            Vue.nextTick(() => {
                console.log('Next tick');
                this.doSceneTransition(nextScene);
                this.isTransitioning = false;
            });
        }

        cancelQuickTransition() {
            if (!this.transitionTimeout) {
                return;
            }
            clearTimeout(this.transitionTimeout);
            this.transitionTimeout = null;
            this.isTransitioning = false;
        }

        toggleAudioFade(source: string) {
            if (store.state.obsDashboardAudioSources[source].fading === 'muted') {
                nodecg.sendMessageToBundle('obsRemotecontrol:fadeInAudio', bundleName, { source });
            } else {
                nodecg.sendMessageToBundle('obsRemotecontrol:fadeOutAudio', bundleName, { source });
            }
        }

        isAudioUnmuted(fade: string): boolean {
            switch (fade) {
                case 'fadein':
                    return true;
                case 'fadeout':
                    return false;
                case 'muted':
                    return false;
                case 'unmuted':
                    return true;
                default:
                    return false;
            }
        }

        canTriggerAudioFade(fade: string): boolean {
            return ['muted', 'unmuted'].includes(fade);
        }
    }
</script>

<style>
    .error-warning {
        color: red;
        font-size: small;
    }

    .stream-volume-multiplier {
        margin-top: -28px;
    }
</style>
