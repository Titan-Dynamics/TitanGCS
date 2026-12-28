import { mount } from '@tgcs/ui'
import { catchErrors } from '@tgcs/ui/shell/errors.ts'
import { endSplash } from './splash.ts'

catchErrors()
const mounted = mount(document.getElementById('root')!)
void endSplash(mounted)
// what goes wrong in it is said, as without a splash screen
await mounted
