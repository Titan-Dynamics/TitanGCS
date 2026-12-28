import { mount } from '@tgcs/ui'
import { catchErrors } from '@tgcs/ui/shell/errors.ts'

catchErrors()
mount(document.getElementById('root')!)
