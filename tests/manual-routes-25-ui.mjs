import {runNewProfileOnboarding} from '../renderer/pro-onboarding.mjs'
runNewProfileOnboarding(window.testWizard).then(value=>window.completed=value)
